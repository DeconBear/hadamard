import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const durationSeconds = Number(process.env.HCANVAS_DESKTOP_VIDEO_SECONDS || 60);
const debugPort = Number(process.env.HCANVAS_DESKTOP_DEBUG_PORT || 9223);
const outputDir = path.join(process.cwd(), 'plan', 'video-acceptance');
await mkdir(outputDir, { recursive: true });
const output = path.join(outputDir, 'desktop-windows.mp4');
const ffmpeg = process.env.HCANVAS_FFMPEG || path.join(process.cwd(), 'plan', 'ffmpeg-full', 'package', 'ffmpeg.exe');
const encoder = spawn(ffmpeg, ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', '2', '-vcodec', 'mjpeg', '-i', '-', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', output], { stdio: ['pipe', 'ignore', 'pipe'] });
let encoderError = '';
encoder.stderr.on('data', chunk => { encoderError += String(chunk); });
const finished = new Promise((resolve, reject) => {
  encoder.once('close', resolve);
  encoder.once('error', reject);
});
let browser;
try {
  const deadline = Date.now() + 30000;
  while (!browser && Date.now() < deadline) {
    try { browser = await chromium.connectOverCDP('http://127.0.0.1:' + debugPort); }
    catch { await new Promise(resolve => setTimeout(resolve, 500)); }
  }
  if (!browser) throw new Error('Electron CDP endpoint did not become available');
  const pageDeadline = Date.now() + 30000;
  while (Date.now() < pageDeadline) {
    const pages = browser.contexts().flatMap(context => context.pages()).filter(page => page.url().startsWith('http://127.0.0.1'));
    if (pages.length) break;
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  const end = Date.now() + durationSeconds * 1000;
  let frames = 0;
  while (Date.now() < end) {
    const pages = browser.contexts().flatMap(context => context.pages()).filter(page => page.url().startsWith('http://127.0.0.1'));
    const page = pages.find(item => item.url().includes('hub=1')) || pages[0];
    if (page && !page.isClosed()) {
      try {
        const image = await page.screenshot({ type: 'jpeg', quality: 70, scale: 'css', timeout: 2000 });
        encoder.stdin.write(image);
        frames += 1;
      } catch { /* navigation or closing page; record the next frame */ }
    }
    await new Promise(resolve => setTimeout(resolve, 400));
  }
  console.log('Captured ' + frames + ' desktop frames');
} finally {
  encoder.stdin.end();
  const code = await Promise.race([
    finished,
    new Promise(resolve => setTimeout(() => { encoder.kill(); resolve(1); }, 10000)),
  ]);
  if (code !== 0) throw new Error('Desktop video encoding failed: ' + encoderError);
  await browser?.close().catch(() => undefined);
}
console.log(output);
