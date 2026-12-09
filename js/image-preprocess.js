/**
 * Offline Image Preprocessing Pipeline for Pharmaceutical Dot-Matrix & Box OCR
 * Handles ROI cropping, rotation, smart upscaling, contrast stretching,
 * inverted (white-on-dark) labels, and Otsu adaptive binarization.
 */

export function cropAndRotateCanvas(source, cropRect = null, rotationDeg = 0, targetWidth = 1280) {
  const srcW = source.videoWidth || source.naturalWidth || source.width;
  const srcH = source.videoHeight || source.naturalHeight || source.height;
  if (!srcW || !srcH) {
    throw new Error("Invalid image source dimensions");
  }

  const rect = cropRect || { x: 0, y: 0, width: srcW, height: srcH };
  const sx = Math.max(0, Math.round(rect.x));
  const sy = Math.max(0, Math.round(rect.y));
  const sw = Math.max(1, Math.min(srcW - sx, Math.round(rect.width)));
  const sh = Math.max(1, Math.min(srcH - sy, Math.round(rect.height)));

  const normRot = ((rotationDeg % 360) + 360) % 360;
  const swapAxes = normRot === 90 || normRot === 270;
  const rotW = swapAxes ? sh : sw;
  const rotH = swapAxes ? sw : sh;

  // Upscale small ROIs so Tesseract LSTM sees crisp ~40-70px tall glyphs
  const scale = rotW < targetWidth ? Math.min(3.0, targetWidth / rotW) : (rotW > 1800 ? 1800 / rotW : 1);
  const outW = Math.max(1, Math.round(rotW * scale));
  const outH = Math.max(1, Math.round(rotH * scale));

  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.save();
  ctx.translate(outW / 2, outH / 2);
  ctx.rotate((normRot * Math.PI) / 180);

  const drawW = swapAxes ? outH : outW;
  const drawH = swapAxes ? outW : outH;
  ctx.drawImage(source, sx, sy, sw, sh, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();

  return canvas;
}

/**
 * Compute Otsu optimal global threshold from a 256-bin grayscale histogram.
 */
function computeOtsuThreshold(hist, totalPixels) {
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];

  let sumB = 0;
  let wB = 0;
  let maxVar = -1;
  let threshold = 128;

  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = totalPixels - wB;
    if (wF === 0) break;

    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const varBetween = wB * wF * (mB - mF) * (mB - mF);
    if (varBetween > maxVar) {
      maxVar = varBetween;
      threshold = t;
    }
  }
  return threshold;
}

/**
 * Preprocess a cropped canvas for OCR.
 * @param {HTMLCanvasElement} srcCanvas
 * @param {'contrast'|'binary'|'invert'|'raw'} mode
 * @returns {HTMLCanvasElement}
 */
export function preprocessForOcr(srcCanvas, mode = "contrast") {
  const w = srcCanvas.width;
  const h = srcCanvas.height;
  const out = document.createElement("canvas");
  out.width = w;
  out.height = h;

  const outCtx = out.getContext("2d", { willReadFrequently: true });
  outCtx.drawImage(srcCanvas, 0, 0);

  if (mode === "raw") return out;

  const imgData = outCtx.getImageData(0, 0, w, h);
  const data = imgData.data;
  const total = w * h;
  const gray = new Uint8Array(total);
  const hist = new Uint32Array(256);

  const doInvert = mode === "invert";

  for (let i = 0, p = 0; i < total; i++, p += 4) {
    let lum = Math.round(0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]);
    if (doInvert) lum = 255 - lum;
    gray[i] = lum;
    hist[lum]++;
  }

  // 2%..98% percentile contrast stretch
  let low = 0;
  let high = 255;
  const cutLow = Math.floor(total * 0.02);
  const cutHigh = Math.ceil(total * 0.98);
  let acc = 0;
  for (let t = 0; t < 256; t++) {
    acc += hist[t];
    if (acc >= cutLow) {
      low = t;
      break;
    }
  }
  acc = 0;
  for (let t = 255; t >= 0; t--) {
    acc += hist[t];
    if (acc >= total - cutHigh) {
      high = t;
      break;
    }
  }
  const span = Math.max(16, high - low);

  const stretchedHist = new Uint32Array(256);
  for (let i = 0; i < total; i++) {
    const v = Math.max(0, Math.min(255, Math.round(((gray[i] - low) * 255) / span)));
    gray[i] = v;
    stretchedHist[v]++;
  }

  if (mode === "binary") {
    const thresh = computeOtsuThreshold(stretchedHist, total);
    for (let i = 0, p = 0; i < total; i++, p += 4) {
      const bin = gray[i] >= thresh ? 255 : 0;
      data[p] = bin;
      data[p + 1] = bin;
      data[p + 2] = bin;
      data[p + 3] = 255;
    }
  } else {
    // Mild unsharp/sharpen on grayscale for crisp dot-matrix edges
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const p = i * 4;
        let val = gray[i];
        if (x > 0 && x < w - 1 && y > 0 && y < h - 1) {
          const avg =
            (gray[i - 1] + gray[i + 1] + gray[i - w] + gray[i + w]) * 0.25;
          val = Math.max(0, Math.min(255, Math.round(val + 0.55 * (val - avg))));
        }
        data[p] = val;
        data[p + 1] = val;
        data[p + 2] = val;
        data[p + 3] = 255;
      }
    }
  }

  outCtx.putImageData(imgData, 0, 0);
  return out;
}

/**
 * Load a File / Blob image into an HTMLImageElement cleanly.
 */
export function loadImageFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}
