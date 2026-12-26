// High-quality covers for the homepage Projects folder, from the originals
// in raw-assets/ → public/work/folder/<slug>.jpg. The case-study heroes are
// 1800px at JPEG 82, which shows once the folder magnifies them on retina.
// Usage: node scripts/build-folder-covers.mjs
import { mkdir } from "node:fs/promises";
import sharp from "sharp";

const RAW = {
  interax: "interax/web-ready-assets/Hero-Interax.png",
  "sirho-frames": "aid/web-ready-assets/Hero-Sirho-Frames.jpg",
  cardo: "cardo/web-ready-assets/Hero-Cardo.png",
  cuttleswish: "cuttleswish/web-ready-assets/Hero-Cuttleswish.png",
  "brushed-lips": "brushed-lips/web-ready-assets/Hero-Brushed-Lips.png",
  verdure: "verdure/web-ready-assets/Hero-verdure.JPG",
};
await mkdir("public/work/folder", { recursive: true });
await Promise.all(
  Object.entries(RAW).map(async ([slug, src]) => {
    const r = await sharp(`raw-assets/${src}`, { limitInputPixels: false })
      .rotate()
      .resize({ width: 2400, withoutEnlargement: true })
      .flatten({ background: "#fff" })
      .toColourspace("srgb")
      .jpeg({ quality: 90, mozjpeg: true, chromaSubsampling: "4:4:4" })
      .toFile(`public/work/folder/${slug}.jpg`);
    console.log(slug, `${r.width}x${r.height}`, `${Math.round(r.size / 1024)}KB`);
  }),
);
