import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';

/** Create a normal E2E page, or a recorded context when explicitly enabled. */
export async function createE2EPage(browser, options = {}) {
  if (process.env.HCANVAS_RECORD_VIDEO !== '1') {
    return { page: await browser.newPage(options), saveVideo: async () => {} };
  }
  const directory = path.resolve(process.env.HCANVAS_VIDEO_DIR || path.join(process.cwd(), 'plan', 'video-acceptance'));
  await mkdir(directory, { recursive: true });
  const viewport = options.viewport || { width: 1440, height: 900 };
  const context = await browser.newContext({
    ...options,
    viewport,
    recordVideo: { dir: directory, size: viewport },
  });
  const page = await context.newPage();
  let saved = false;
  return {
    page,
    async saveVideo(name) {
      if (saved) return;
      saved = true;
      const video = page.video();
      await context.close().catch(() => undefined);
      if (video) await video.saveAs(path.join(directory, name.endsWith('.webm') ? name : name + '.webm'));
    },
  };
}

