import type { HcBlock, HcPage } from '../types.js';
import { shapeSvgMarkup } from '../shapes.js';
import { curveSvgMarkup } from '../curves.js';
import { arcSvgMarkup } from '../arcs.js';
import { vectorSvgMarkup } from '../vector.js';
import { blocksInStackOrder } from '../layers.js';

function escapeXml(value: unknown): string {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function dimensions(markup: string, block: HcBlock): string {
  return markup.replace(/<svg\b[^>]*>/u, tag => {
    const clean = tag.replace(/\s(?:width|height)="[^"]*"/gu, '');
    return clean.replace('<svg', '<svg width="' + Math.max(1, block.w) + '" height="' + Math.max(1, block.h) + '"');
  });
}

function textMarkup(block: HcBlock, source: string): string {
  const style = block.style || {};
  const size = Math.max(6, Number(style.fontSize || 18));
  const lines = source.replace(/\r/g, '').split('\n').filter((_, index, all) => index < Math.max(1, Math.ceil(block.h / (size * 1.3))) && all.length > 0);
  const anchor = style.align === 'left' ? 'start' : style.align === 'right' ? 'end' : 'middle';
  const x = style.align === 'left' ? 10 : style.align === 'right' ? block.w - 10 : block.w / 2;
  const startY = Math.max(size, (block.h - (lines.length - 1) * size * 1.25) / 2);
  return '<text x="' + x + '" y="' + startY + '" fill="' + escapeXml(style.color || '#1d232e') + '" font-family="' + escapeXml(style.fontFamily || 'Inter, sans-serif') + '" font-size="' + size + '" font-weight="' + Number(style.fontWeight || 500) + '" text-anchor="' + anchor + '">' + lines.map((line, index) => '<tspan x="' + x + '" dy="' + (index ? size * 1.25 : 0) + '">' + escapeXml(line) + '</tspan>').join('') + '</text>';
}

function plainMarkdown(source: string): string {
  return source.replace(/^\s{0,3}#{1,6}\s+/gmu, '').replace(/[*_`~]/gu, '').replace(/\[([^\]]+)\]\([^)]+\)/gu, '$1');
}

function blockMarkup(block: HcBlock): string {
  if (block.type === 'shape') return dimensions(shapeSvgMarkup(block), block) + textMarkup(block, block.text || '');
  if (block.type === 'curve') return dimensions(curveSvgMarkup(block), block);
  if (block.type === 'arc') return dimensions(arcSvgMarkup(block), block);
  if (block.type === 'freehand' || block.type === 'arrow') return dimensions(vectorSvgMarkup(block), block) + (block.label ? textMarkup(block, block.label) : '');
  if (block.type === 'text') return textMarkup(block, block.text || '');
  if (block.type === 'markdown') return textMarkup(block, plainMarkdown(block.markdown || ''));
  if (block.type === 'code') return '<rect width="' + block.w + '" height="' + block.h + '" rx="10" fill="#171923"/>' + textMarkup({ ...block, style: { ...(block.style || {}), color: '#e2e8f0', fontSize: Number(block.style?.fontSize || 12) } }, block.code || '');
  return '<rect width="' + block.w + '" height="' + block.h + '" rx="8" fill="#f4f0e9" stroke="#d9d3c7"/>' + textMarkup(block, block.name || block.type || 'Unsupported block');
}

export function canvasFigureSnapshot(page: HcPage, blockIds: string[]): { svg: string; width: number; height: number } {
  const selected = new Set(blockIds);
  const blocks = blocksInStackOrder(page).filter(block => selected.has(block.id));
  if (!blocks.length) throw new Error('Select at least one canvas block for the Notebook figure.');
  const minX = Math.min(...blocks.map(block => block.x));
  const minY = Math.min(...blocks.map(block => block.y));
  const maxX = Math.max(...blocks.map(block => block.x + block.w));
  const maxY = Math.max(...blocks.map(block => block.y + block.h));
  const padding = 24;
  const width = Math.max(1, Math.ceil(maxX - minX + padding * 2));
  const height = Math.max(1, Math.ceil(maxY - minY + padding * 2));
  const body = blocks.map(block => {
    const x = block.x - minX + padding;
    const y = block.y - minY + padding;
    const rotation = block.rotation ? ' rotate(' + block.rotation + ' ' + block.w / 2 + ' ' + block.h / 2 + ')' : '';
    const opacity = block.style?.opacity === undefined ? '' : ' opacity="' + Math.max(0, Math.min(1, block.style.opacity)) + '"';
    return '<g transform="translate(' + x + ' ' + y + ')' + rotation + '"' + opacity + '>' + blockMarkup(block) + '</g>';
  }).join('');
  return {
    width,
    height,
    svg: '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height + '" viewBox="0 0 ' + width + ' ' + height + '"><title>' + escapeXml(page.name || 'Canvas figure') + '</title><rect width="100%" height="100%" fill="' + escapeXml(page.background || '#ffffff') + '"/>' + body + '</svg>',
  };
}
