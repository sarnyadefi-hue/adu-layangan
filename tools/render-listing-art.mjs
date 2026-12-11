// Renders listing/icon.png, cover.png, cover-portrait.png from
// tools/listing-art.html using the video-pipeline headless Chromium.
import { chromium } from '/home/hatch/workspace/tools/video-pipeline/node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.dirname(here);
const exe = '/home/hatch/workspace/tools/video-pipeline/browsers/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell';
const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.goto('file://' + path.join(here, 'listing-art.html'));
const jobs = [['icon', 'icon.png'], ['cover', 'cover.png'], ['portrait', 'cover-portrait.png']];
fs.mkdirSync(path.join(root, 'listing'), { recursive: true });
for (const [mode, file] of jobs) {
  const dataUrl = await page.evaluate((m) => window.__art(m), mode);
  const buf = Buffer.from(dataUrl.split(',')[1], 'base64');
  fs.writeFileSync(path.join(root, 'listing', file), buf);
  console.log(file, buf.length, 'bytes');
}
await browser.close();
