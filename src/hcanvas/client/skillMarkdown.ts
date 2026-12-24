import { renderMarkdownHtml } from '../markdown.js';
import type { HcPage } from '../types.js';

export interface SkillMarkdownParts {
  /** Exact original YAML frontmatter including --- fences and trailing newline, or an empty string. */
  frontmatter: string;
  body: string;
  eol: '\n' | '\r\n';
}

export function isSkillMarkdownPath(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  return lower.endsWith('.md') || lower.endsWith('.markdown');
}

export function splitSkillMarkdownSource(source: string): SkillMarkdownParts {
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  const match = /^(?:\uFEFF)?---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:(?:\r?\n)+|$)/u.exec(source);
  if (!match || match.index !== 0) return { frontmatter: '', body: source, eol };
  return { frontmatter: match[0], body: source.slice(match[0].length), eol };
}

export function joinSkillMarkdownSource(parts: SkillMarkdownParts, body = parts.body): string {
  const normalized = body.replace(/\r?\n/g, parts.eol);
  return parts.frontmatter + normalized;
}

/** Build a no-script HTML surface for the shared same-origin rich Markdown editor. */
export function skillMarkdownPage(skillId: string, filePath: string, body: string): HcPage {
  const html = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<style>' +
    'html,body{margin:0;min-height:100%;background:#fff;color:#252a34}body{box-sizing:border-box;padding:20px 24px 48px;font:14px/1.68 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;outline:none}' +
    'h1,h2,h3,h4{font-family:Inter,ui-sans-serif,system-ui,sans-serif;line-height:1.25;letter-spacing:-.02em;margin:1.2em 0 .45em}h1{font-size:27px;margin-top:.2em}h2{font-size:21px}h3{font-size:17px}h4{font-size:15px}' +
    'p{margin:.55em 0}ul,ol{padding-left:24px}li{margin:.22em 0}blockquote{margin:14px 0;padding:8px 14px;border-left:3px solid #b8a9df;background:#f8f5fd;color:#5f596b;border-radius:0 8px 8px 0}' +
    'code{padding:1px 5px;border-radius:4px;background:#f1f3f7;font:12.5px ui-monospace,Consolas,monospace}pre{padding:13px 15px;border-radius:10px;background:#111827;color:#e5e7eb;overflow:auto}pre code{padding:0;background:transparent;color:inherit;font:12px/1.6 ui-monospace,Consolas,monospace}' +
    'a{color:#4f46b8;text-decoration:underline;text-underline-offset:2px}img{max-width:100%;height:auto;border-radius:8px}hr{border:0;border-top:1px solid #e3e7ed;margin:20px 0}' +
    'table{border-collapse:collapse;display:block;max-width:100%;overflow:auto;margin:14px 0;font-size:13px}th,td{border:1px solid #dfe4ec;padding:6px 10px;text-align:left}th{background:#f5f7fa}' +
    'input[type="checkbox"]{margin-right:6px}.markdown-empty{color:#98a2b3;font-style:italic}' +
    '</style></head><body class="hc-markdown-page">' + renderMarkdownHtml(body) + '</body></html>';
  return {
    id: 'skill-markdown:' + skillId + ':' + filePath,
    name: filePath,
    mode: 'html',
    width: 960,
    height: 640,
    background: '#ffffff',
    html,
  };
}
