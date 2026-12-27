// node scripts/villa3d/pack.mjs <bake-dir>: the baked light as two small greyscale pictures.
import sharp from "sharp";
import { copyFileSync, readFileSync, statSync } from "node:fs";
const from = process.argv[2], to = "src/components/marketing/villa";
for (const n of ["sky", "lamp"]) {
  const raw = readFileSync(`${from}/${n}.gray`), size = Math.sqrt(raw.length);
  await sharp(raw, { raw: { width: size, height: size, channels: 1 } }).median(3).webp({ quality: 74, effort: 6 }).toFile(`${to}/${n}.webp`);
}
copyFileSync(`${from}/villa.bin`, `${to}/villa.bin`);
for (const f of ["villa.bin", "sky.webp", "lamp.webp"]) console.log(f, (statSync(`${to}/${f}`).size / 1024).toFixed(0), "KB");
