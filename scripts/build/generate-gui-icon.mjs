// Generates the Hadamard GUI app icons (assets/hadamard-icon.png and
// assets/hadamard-icon.ico) with no external dependencies. Geometry and colours
// come from the shared brand mark data used by the in-app SVG icon, so chrome
// logos, Windows taskbar icons and packaged icons cannot drift apart.
import zlib from 'node:zlib';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const BRAND_PATH = path.join(ROOT, 'src', 'hadamard', 'gui', 'hadamardBrandMark.json');
export const HADAMARD_BRAND_MARK_DATA = JSON.parse(readFileSync(BRAND_PATH, 'utf8'));

const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, y * stride + stride);
  }
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

/** Render the shared brand data into a rounded-square RGBA icon at `size` px. */
export function renderHadamardBrandMarkRgba(size, data = HADAMARD_BRAND_MARK_DATA) {
  const targetSize = Math.max(1, Math.floor(Number(size) || data.icon.size));
  const ratio = targetSize / data.icon.size;
  const px = Buffer.alloc(targetSize * targetSize * 4);

  function blend(x, y, r, g, b, cov) {
    if (cov <= 0) return;
    cov = clamp(cov, 0, 1);
    const i = (y * targetSize + x) * 4;
    const da = px[i + 3] / 255;
    const outA = cov + da * (1 - cov);
    if (outA <= 0) return;
    px[i] = Math.round((r * cov + px[i] * da * (1 - cov)) / outA);
    px[i + 1] = Math.round((g * cov + px[i + 1] * da * (1 - cov)) / outA);
    px[i + 2] = Math.round((b * cov + px[i + 2] * da * (1 - cov)) / outA);
    px[i + 3] = Math.round(outA * 255);
  }

  function roundedRectCoverage(x, y, cx, cy, hw, hh, radius) {
    const qx = Math.abs(x + 0.5 - cx) - (hw - radius);
    const qy = Math.abs(y + 0.5 - cy) - (hh - radius);
    const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
    const inside = Math.min(Math.max(qx, qy), 0);
    return clamp(0.5 - (outside + inside - radius), 0, 1);
  }

  function circleCoverage(x, y, cx, cy, radius) {
    return clamp(radius + 0.5 - Math.hypot(x + 0.5 - cx, y + 0.5 - cy), 0, 1);
  }

  function circleStrokeCoverage(x, y, cx, cy, radius, halfWidth) {
    const dist = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
    return clamp(halfWidth + 0.5 - Math.abs(dist - radius), 0, 1);
  }

  function segmentCoverage(x, y, ax, ay, bx, by, halfWidth) {
    const vx = bx - ax;
    const vy = by - ay;
    const len2 = vx * vx + vy * vy || 1;
    const t = clamp(((x + 0.5 - ax) * vx + (y + 0.5 - ay) * vy) / len2, 0, 1);
    const dist = Math.hypot(x + 0.5 - (ax + t * vx), y + 0.5 - (ay + t * vy));
    return clamp(halfWidth + 0.5 - dist, 0, 1);
  }

  const center = targetSize / 2;
  const scale = data.icon.logoScale * ratio;
  const logoPoint = ([x, y]) => [center + (x - 12) * scale, center + (y - 12) * scale];
  const centerPoint = logoPoint([data.centerCircle.cx, data.centerCircle.cy]);
  const nodes = data.nodes.map(node => ({
    center: logoPoint([node.cx, node.cy]),
    radius: node.r * scale,
  }));
  const connectors = data.connectors.map(([from, to]) => [logoPoint(from), logoPoint(to)]);
  const sparkPoints = data.spark.map(point => logoPoint(point));
  const strokeHalfWidth = data.strokeWidth * scale / 2;
  const tileMargin = data.icon.tileMargin * ratio;
  const tileRadius = data.icon.tileRadius * ratio;
  const tileHalfSize = center - tileMargin;
  const gradientSpan = (targetSize - tileMargin * 2) * 2;
  const [startR, startG, startB] = data.icon.tileStart;
  const [endR, endG, endB] = data.icon.tileEnd;
  const [fgR, fgG, fgB] = data.icon.foreground;

  for (let y = 0; y < targetSize; y++) {
    for (let x = 0; x < targetSize; x++) {
      const tileCov = roundedRectCoverage(x, y, center, center, tileHalfSize, tileHalfSize, tileRadius);
      if (tileCov > 0) {
        const t = clamp((x + y - tileMargin * 2) / gradientSpan, 0, 1);
        blend(
          x, y,
          Math.round(startR + (endR - startR) * t),
          Math.round(startG + (endG - startG) * t),
          Math.round(startB + (endB - startB) * t),
          tileCov,
        );
      }

      let mark = circleStrokeCoverage(x, y, centerPoint[0], centerPoint[1], data.centerCircle.r * scale, strokeHalfWidth);
      for (const node of nodes) {
        mark = Math.max(mark, circleStrokeCoverage(x, y, node.center[0], node.center[1], node.radius, strokeHalfWidth));
      }
      for (const [from, to] of connectors) {
        mark = Math.max(mark, segmentCoverage(x, y, from[0], from[1], to[0], to[1], strokeHalfWidth));
      }
      for (let i = 0; i < sparkPoints.length; i++) {
        const from = sparkPoints[i];
        const to = sparkPoints[(i + 1) % sparkPoints.length];
        mark = Math.max(mark, segmentCoverage(x, y, from[0], from[1], to[0], to[1], strokeHalfWidth));
        mark = Math.max(mark, circleCoverage(x, y, from[0], from[1], strokeHalfWidth));
      }
      if (mark > 0) blend(x, y, fgR, fgG, fgB, mark);
    }
  }
  return px;
}

/** Render the shared brand data into a rounded-square RGBA app icon PNG. */
export function renderHadamardBrandMarkPng(data = HADAMARD_BRAND_MARK_DATA, size = data.icon.size) {
  const rgba = renderHadamardBrandMarkRgba(size, data);
  return encodePng(size, size, rgba);
}

function encodeDibEntry(size, rgba) {
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0);
  header.writeInt32LE(size, 4);
  header.writeInt32LE(size * 2, 8);
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(32, 14);
  header.writeUInt32LE(0, 16);
  header.writeUInt32LE(size * size * 4, 20);
  const xor = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    const srcY = size - 1 - y;
    for (let x = 0; x < size; x++) {
      const s = (srcY * size + x) * 4;
      const d = (y * size + x) * 4;
      xor[d] = rgba[s + 2];
      xor[d + 1] = rgba[s + 1];
      xor[d + 2] = rgba[s];
      xor[d + 3] = rgba[s + 3];
    }
  }
  const rowStride = Math.ceil(size / 32) * 4;
  const mask = Buffer.alloc(rowStride * size);
  for (let y = 0; y < size; y++) {
    const srcY = size - 1 - y;
    for (let x = 0; x < size; x++) {
      if (rgba[(srcY * size + x) * 4 + 3] < 128) {
        mask[y * rowStride + Math.floor(x / 8)] |= 1 << (7 - (x % 8));
      }
    }
  }
  return Buffer.concat([header, xor, mask]);
}

/** Render a Windows multi-resolution ICO from the same shared brand data. */
export function renderHadamardBrandMarkIco(data = HADAMARD_BRAND_MARK_DATA) {
  const sizes = [...ICO_SIZES];
  const images = sizes.map((size) => {
    const rgba = renderHadamardBrandMarkRgba(size, data);
    return {
      size,
      data: size >= 256 ? encodePng(size, size, rgba) : encodeDibEntry(size, rgba),
    };
  });
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  const entries = [];
  let offset = 6 + images.length * 16;
  for (const image of images) {
    const entry = Buffer.alloc(16);
    entry[0] = image.size >= 256 ? 0 : image.size;
    entry[1] = image.size >= 256 ? 0 : image.size;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(image.data.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += image.data.length;
  }
  return Buffer.concat([header, ...entries, ...images.map((image) => image.data)]);
}

const DIRECT = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (DIRECT) {
  const outDir = path.join(ROOT, 'assets');
  const pngPath = path.join(outDir, 'hadamard-icon.png');
  const icoPath = path.join(outDir, 'hadamard-icon.ico');
  const renderedPng = renderHadamardBrandMarkPng();
  const renderedIco = renderHadamardBrandMarkIco();
  if (process.argv.includes('--check')) {
    const existingPng = existsSync(pngPath) ? readFileSync(pngPath) : null;
    const existingIco = existsSync(icoPath) ? readFileSync(icoPath) : null;
    const pngOk = Boolean(existingPng && existingPng.equals(renderedPng));
    const icoOk = Boolean(existingIco && existingIco.equals(renderedIco));
    if (!pngOk || !icoOk) {
      process.stderr.write(
        'hadamard-icon.png / hadamard-icon.ico do not match src/hadamard/gui/hadamardBrandMark.json'
        + (pngOk ? '' : '\n- assets/hadamard-icon.png is stale')
        + (icoOk ? '' : '\n- assets/hadamard-icon.ico is stale')
        + '\nRun: node scripts/build/generate-gui-icon.mjs\n',
      );
      process.exit(1);
    }
    process.stdout.write('hadamard-icon.png and hadamard-icon.ico match shared brand mark data\n');
  } else {
    mkdirSync(outDir, { recursive: true });
    writeFileSync(pngPath, renderedPng);
    writeFileSync(icoPath, renderedIco);
    process.stdout.write(`wrote ${pngPath} and ${icoPath} (${HADAMARD_BRAND_MARK_DATA.icon.size}px png / ${ICO_SIZES.join(',')}px ico)\n`);
  }
}
