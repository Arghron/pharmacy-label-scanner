/**
 * Offline Image Preprocessing Pipeline for Pharmaceutical Dot-Matrix & Box OCR
 * Handles ROI cropping, rotation, smart upscaling, local illumination normalization,
 * Bradley-Roth integral-image adaptive thresholding, inverted labels, and tight-word PSM 7 crops.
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
  const scale = rotW < targetWidth ? Math.min(3.0, targetWidth / rotW) : rotW > 1800 ? 1800 / rotW : 1;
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
 * Build a 1-padded 2D integral image (size (w+1)*(h+1)) for O(1) local box sums.
 */
export function buildIntegralImage(gray, w, h) {
  const stride = w + 1;
  const integral = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let rowSum = 0;
    const rowOff = y * w;
    const intRow = (y + 1) * stride;
    const prevIntRow = y * stride;
    for (let x = 0; x < w; x++) {
      rowSum += gray[rowOff + x];
      integral[intRow + x + 1] = integral[prevIntRow + x + 1] + rowSum;
    }
  }
  return integral;
}

function getBoxMean(integral, w, h, x0, y0, x1, y1) {
  const stride = w + 1;
  const cx0 = Math.max(0, x0);
  const cy0 = Math.max(0, y0);
  const cx1 = Math.min(w - 1, x1);
  const cy1 = Math.min(h - 1, y1);
  const count = Math.max(1, (cx1 - cx0 + 1) * (cy1 - cy0 + 1));
  const sum =
    integral[(cy1 + 1) * stride + (cx1 + 1)] -
    integral[cy0 * stride + (cx1 + 1)] -
    integral[(cy1 + 1) * stride + cx0] +
    integral[cy0 * stride + cx0];
  return sum / count;
}

/**
 * Normalize uneven illumination across shadowed cardboard while preserving smooth
 * grayscale anti-aliasing (critical for distinguishing Z vs 2, B vs 8, etc.).
 */
export function normalizeIllumination(gray, w, h, radius = 24) {
  const integral = buildIntegralImage(gray, w, h);
  const out = new Uint8Array(w * h);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const localMean = getBoxMean(integral, w, h, x - radius, y - radius, x + radius, y + radius);
      const denom = Math.max(45, localMean * 1.06);
      const val = Math.round((gray[idx] / denom) * 238);
      out[idx] = val < 0 ? 0 : val > 255 ? 255 : val;
    }
  }
  return out;
}

/**
 * Percentile contrast stretch (default 1%..99%) on a Uint8Array grayscale buffer.
 */
function stretchPercentile(gray, lowPct = 0.01, highPct = 0.99) {
  const total = gray.length;
  const hist = new Uint32Array(256);
  for (let i = 0; i < total; i++) hist[gray[i]]++;

  let low = 0;
  let high = 255;
  const cutLow = Math.floor(total * lowPct);
  const cutHigh = Math.ceil(total * highPct);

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

  const span = Math.max(20, high - low);
  const out = new Uint8Array(total);
  for (let i = 0; i < total; i++) {
    const v = Math.round(((gray[i] - low) * 255) / span);
    out[i] = v < 0 ? 0 : v > 255 ? 255 : v;
  }
  return out;
}

/**
 * Preprocess a cropped canvas for OCR.
 * @param {HTMLCanvasElement} srcCanvas
 * @param {'contrast'|'binary'|'invert'|'dotmatrix'|'raw'} mode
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
  const rawGray = new Uint8Array(total);
  const doInvert = mode === "invert";

  for (let i = 0, p = 0; i < total; i++, p += 4) {
    let lum = Math.round(0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]);
    if (doInvert) lum = 255 - lum;
    rawGray[i] = lum;
  }

  if (mode === "binary") {
    // Bradley-Roth integral-image local adaptive threshold (handles dark fingers & shadows)
    const normGray = normalizeIllumination(rawGray, w, h, Math.max(18, Math.round(w / 28)));
    const integral = buildIntegralImage(normGray, w, h);
    const win = Math.max(25, Math.round(w / 24));
    const half = Math.floor(win / 2);
    const t = 0.14;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const p = i * 4;
        const localMean = getBoxMean(integral, w, h, x - half, y - half, x + half, y + half);
        const bin = normGray[i] < localMean * (1 - t) ? 0 : 255;
        data[p] = bin;
        data[p + 1] = bin;
        data[p + 2] = bin;
        data[p + 3] = 255;
      }
    }
  } else if (mode === "dotmatrix") {
    // Bridge disconnected CIJ inkjet dot-matrix strokes via grayscale morphological closing
    const normRadius = Math.max(18, Math.round(Math.min(w, h) / 14));
    const illum = normalizeIllumination(rawGray, w, h, normRadius);
    const closed = new Uint8Array(total);
    const dilatedInk = new Uint8Array(total);

    // 1) Dark-ink dilation (3x3 minimum luminance) connects nearby ink dots
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - 1);
      const y1 = Math.min(h - 1, y + 1);
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - 1);
        const x1 = Math.min(w - 1, x + 1);
        let minV = 255;
        for (let yy = y0; yy <= y1; yy++) {
          for (let xx = x0; xx <= x1; xx++) {
            const v = illum[yy * w + xx];
            if (v < minV) minV = v;
          }
        }
        dilatedInk[y * w + x] = minV;
      }
    }

    // 2) Light erosion (3x3 gentle max weighted with original) preserves Z/7 sharp corners
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - 1);
      const y1 = Math.min(h - 1, y + 1);
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - 1);
        const x1 = Math.min(w - 1, x + 1);
        let maxV = 0;
        for (let yy = y0; yy <= y1; yy++) {
          for (let xx = x0; xx <= x1; xx++) {
            const v = dilatedInk[yy * w + xx];
            if (v > maxV) maxV = v;
          }
        }
        closed[y * w + x] = Math.round(maxV * 0.65 + dilatedInk[y * w + x] * 0.35);
      }
    }

    const stretched = stretchPercentile(closed, 0.01, 0.99);
    for (let i = 0, p = 0; i < total; i++, p += 4) {
      const val = stretched[i];
      data[p] = val;
      data[p + 1] = val;
      data[p + 2] = val;
      data[p + 3] = 255;
    }
  } else {
    // 'contrast' or 'invert': local illumination normalization + gentle stretch + light sharpen
    const normRadius = Math.max(18, Math.round(Math.min(w, h) / 14));
    const illum = normalizeIllumination(rawGray, w, h, normRadius);
    const stretched = stretchPercentile(illum, 0.01, 0.99);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const p = i * 4;
        let val = stretched[i];
        if (x > 0 && x < w - 1 && y > 0 && y < h - 1) {
          const avg = (stretched[i - 1] + stretched[i + 1] + stretched[i - w] + stretched[i + w]) * 0.25;
          val = Math.max(0, Math.min(255, Math.round(val + 0.45 * (val - avg))));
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
 * Tightly crop a word bounding box from the clean un-binarized canvas,
 * upscale so text height ~ targetHeight (clamped 1.5x..3.5x), normalize illumination
 * in grayscale, and add a seamless white quiet border for optimal Tesseract PSM 7 reading.
 */
export function cropWordForSingleLineOcr(srcCanvas, bbox, targetHeight = 60) {
  if (!srcCanvas || !bbox) return null;
  const wordH = Math.max(1, (bbox.y1 || 0) - (bbox.y0 || 0));

  const padX = Math.max(12, Math.round(wordH * 0.45));
  const padY = Math.max(8, Math.round(wordH * 0.4));

  const sx = Math.max(0, Math.floor(bbox.x0 - padX));
  const sy = Math.max(0, Math.floor(bbox.y0 - padY));
  const ex = Math.min(srcCanvas.width, Math.ceil(bbox.x1 + padX));
  const ey = Math.min(srcCanvas.height, Math.ceil(bbox.y1 + padY));
  const sw = Math.max(1, ex - sx);
  const sh = Math.max(1, ey - sy);

  const scale = Math.max(1.5, Math.min(3.5, targetHeight / wordH));
  const scaledW = Math.round(sw * scale);
  const scaledH = Math.round(sh * scale);
  const border = 8;

  const temp = document.createElement("canvas");
  temp.width = scaledW;
  temp.height = scaledH;
  const tCtx = temp.getContext("2d", { willReadFrequently: true });
  tCtx.imageSmoothingEnabled = true;
  tCtx.imageSmoothingQuality = "high";
  tCtx.drawImage(srcCanvas, sx, sy, sw, sh, 0, 0, scaledW, scaledH);

  const imgData = tCtx.getImageData(0, 0, scaledW, scaledH);
  const data = imgData.data;
  const total = scaledW * scaledH;
  const gray = new Uint8Array(total);
  for (let i = 0, p = 0; i < total; i++, p += 4) {
    gray[i] = Math.round(0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]);
  }
  const illum = normalizeIllumination(gray, scaledW, scaledH, Math.max(14, Math.round(scaledH * 0.3)));
  const stretched = stretchPercentile(illum, 0.01, 0.99);
  for (let i = 0, p = 0; i < total; i++, p += 4) {
    const v = stretched[i];
    data[p] = v;
    data[p + 1] = v;
    data[p + 2] = v;
    data[p + 3] = 255;
  }
  tCtx.putImageData(imgData, 0, 0);

  const out = document.createElement("canvas");
  out.width = scaledW + border * 2;
  out.height = scaledH + border * 2;
  const oCtx = out.getContext("2d");
  oCtx.fillStyle = "#ffffff";
  oCtx.fillRect(0, 0, out.width, out.height);
  oCtx.drawImage(temp, border, border);

  return out;
}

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
