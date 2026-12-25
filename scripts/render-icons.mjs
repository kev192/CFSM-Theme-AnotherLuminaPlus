// 用 Playwright 把 探针图标.svg 渲染成多尺寸 PNG、apple-touch-icon 与 favicon.ico
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const root = process.argv[2];
const svg = fs.readFileSync(path.join(root, "探针图标.svg"), "utf8");
// iOS 主屏幕图标：满版不透明（系统自己裁圆角），去掉圆角与描边
const fullBleed = svg
  .replace('<rect width="64" height="64" rx="14" fill="url(#bg)"/>', '<rect width="64" height="64" fill="url(#bg)"/>')
  .replace(/<rect x="0.5"[^>]*\/>/, "");

const browser = await chromium.launch();
const page = await browser.newPage();

async function render(markup, size) {
  const sized = markup.replace(/width="512" height="512"/, `width="${size}" height="${size}"`);
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<html><body style="margin:0;background:transparent">${sized}</body></html>`,
  );
  return page.locator("svg").screenshot({ omitBackground: true });
}

const pngs = {};
for (const size of [16, 32, 48, 64, 128, 180, 256, 512]) {
  pngs[size] = await render(svg, size);
  if ([32, 64, 128, 256, 512].includes(size)) {
    fs.writeFileSync(path.join(root, `探针图标-${size}.png`), pngs[size]);
  }
}
fs.writeFileSync(path.join(root, "src/assets/apple-touch-icon.png"), await render(fullBleed, 180));
fs.writeFileSync(path.join(root, "探针图标-apple-touch.png"), await render(fullBleed, 180));
await browser.close();

// favicon.ico：PNG 内嵌格式（16/32/48/256）
const sizes = [16, 32, 48, 256];
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
let offset = 6 + 16 * sizes.length;
const entries = [];
for (const s of sizes) {
  const e = Buffer.alloc(16);
  e.writeUInt8(s >= 256 ? 0 : s, 0);
  e.writeUInt8(s >= 256 ? 0 : s, 1);
  e.writeUInt16LE(1, 4);
  e.writeUInt16LE(32, 6);
  e.writeUInt32LE(pngs[s].length, 8);
  e.writeUInt32LE(offset, 12);
  offset += pngs[s].length;
  entries.push(e);
}
fs.writeFileSync(
  path.join(root, "favicon.ico"),
  Buffer.concat([header, ...entries, ...sizes.map((s) => pngs[s])]),
);
console.log("done");
