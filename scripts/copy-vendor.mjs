import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function copyFile(srcRel, destRel) {
  const src = path.join(ROOT, srcRel);
  const dest = path.join(ROOT, destRel);
  if (!fs.existsSync(src)) {
    throw new Error(`Missing source file: ${src}`);
  }
  ensureDir(path.dirname(dest));
  fs.copyFileSync(src, dest);
  return destRel.replace(/\\/g, "/");
}

// Pure-Node PNG generator for crisp offline PWA icons
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function createIconPng(size, destRel) {
  const raw = Buffer.alloc(size * (1 + size * 4));
  const bg = [15, 118, 110, 255];    // #0f766e teal
  const dark = [15, 23, 42, 255];    // #0f172a slate
  const white = [255, 255, 255, 255];

  const pad = Math.round(size * 0.14);
  const inner = size - pad * 2;
  const radius = Math.round(size * 0.18);

  function inRoundedRect(x, y, rx, ry, rw, rh, r) {
    if (x < rx || x >= rx + rw || y < ry || y >= ry + rh) return false;
    const dx = Math.max(rx + r - x, 0, x - (rx + rw - r - 1));
    const dy = Math.max(ry + r - y, 0, y - (ry + rh - r - 1));
    return dx * dx + dy * dy <= r * r;
  }

  for (let y = 0; y < size; y++) {
    const rowStart = y * (1 + size * 4);
    raw[rowStart] = 0; // filter type 0
    for (let x = 0; x < size; x++) {
      let col = bg;
      if (!inRoundedRect(x, y, 0, 0, size, size, radius)) {
        col = dark;
      } else if (x >= pad && x < pad + inner && y >= pad && y < pad + inner) {
        // Draw stylized 2D matrix / Rx grid inside white card
        const lx = (x - pad) / inner;
        const ly = (y - pad) / inner;
        col = white;
        const gx = Math.floor(lx * 7);
        const gy = Math.floor(ly * 7);
        const isFinderTL = gx <= 2 && gy <= 2 && !(gx === 1 && gy === 1);
        const isFinderTR = gx >= 4 && gy <= 2 && !(gx === 5 && gy === 1);
        const isFinderBL = gx <= 2 && gy >= 4 && !(gx === 1 && gy === 5);
        const isData = (gx === 4 && gy === 4) || (gx === 6 && gy === 4) || (gx === 5 && gy === 5) || (gx === 4 && gy === 6) || (gx === 6 && gy === 6);
        if (
          lx > 0.1 && lx < 0.9 && ly > 0.1 && ly < 0.9 &&
          (isFinderTL || isFinderTR || isFinderBL || isData)
        ) {
          col = dark;
        }
      }
      const p = rowStart + 1 + x * 4;
      raw[p] = col[0];
      raw[p + 1] = col[1];
      raw[p + 2] = col[2];
      raw[p + 3] = col[3];
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw);
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const png = Buffer.concat([
    sig,
    makeChunk("IHDR", ihdr),
    makeChunk("IDAT", idat),
    makeChunk("IEND", Buffer.alloc(0))
  ]);

  const dest = path.join(ROOT, destRel);
  ensureDir(path.dirname(dest));
  fs.writeFileSync(dest, png);
  return destRel.replace(/\\/g, "/");
}

function main() {
  const manifestFiles = [];

  // Tesseract.js browser bundle + worker
  manifestFiles.push(copyFile("node_modules/tesseract.js/dist/tesseract.min.js", "vendor/tesseract/tesseract.min.js"));
  manifestFiles.push(copyFile("node_modules/tesseract.js/dist/worker.min.js", "vendor/tesseract/worker.min.js"));

  // Tesseract.js-core WASM builds (LSTM + SIMD-LSTM)
  const coreFiles = [
    "tesseract-core-lstm.js",
    "tesseract-core-lstm.wasm",
    "tesseract-core-lstm.wasm.js",
    "tesseract-core-simd-lstm.js",
    "tesseract-core-simd-lstm.wasm",
    "tesseract-core-simd-lstm.wasm.js"
  ];
  for (const f of coreFiles) {
    manifestFiles.push(copyFile(`node_modules/tesseract.js-core/${f}`, `vendor/tesseract/${f}`));
  }

  // Tesseract traineddata (4.0.0_best_int for compact + accurate LSTM offline OCR)
  const langs = ["eng", "chi_tra", "chi_sim"];
  for (const lang of langs) {
    const bestIntPath = `node_modules/@tesseract.js-data/${lang}/4.0.0_best_int/${lang}.traineddata.gz`;
    const fallbackPath = `node_modules/@tesseract.js-data/${lang}/4.0.0/${lang}.traineddata.gz`;
    const src = fs.existsSync(path.join(ROOT, bestIntPath)) ? bestIntPath : fallbackPath;
    manifestFiles.push(copyFile(src, `vendor/tesseract/lang/${lang}.traineddata.gz`));
  }

  // bwip-js offline browser bundle
  manifestFiles.push(copyFile("node_modules/bwip-js/dist/bwip-js-min.js", "vendor/bwip-js/bwip-js-min.js"));

  // PWA PNG icons
  manifestFiles.push(createIconPng(192, "icons/icon-192.png"));
  manifestFiles.push(createIconPng(512, "icons/icon-512.png"));

  const outManifest = path.join(ROOT, "vendor/manifest-files.json");
  fs.writeFileSync(outManifest, JSON.stringify({ files: manifestFiles }, null, 2) + "\n", "utf8");
  console.log(`Copied ${manifestFiles.length} vendor/icon assets and wrote vendor/manifest-files.json`);
}

main();
