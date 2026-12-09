/**
 * Offline Drug Box Identity Recognizer & Reference Photo Store (IndexedDB + Visual Descriptors)
 * 100% offline: zero network requests, pure JS + Browser IndexedDB / Canvas APIs.
 *
 * Combines 3 fast identification signals:
 *  1) 1D/2D Barcode GTIN or Item Code exact match
 *  2) Illumination-normalized multi-cue visual descriptor matching (up to 10 ref photos per item)
 *  3) OCR Drug Name / Brand / Strength token scoring
 */
import { normalizeGtin14 } from "./barcode-engine.js";

export const MAX_REF_IMAGES_PER_ITEM = 10;

const REF_DB_NAME = "pharmacy_box_ref_db_v1";
const REF_STORE_NAME = "itemRefImages";
const DESC_GRID_SIZE = 48;
const DESC_DIM = 204;

const PACKAGING_STOPWORDS = new Set([
  "TABLET", "TAB", "TABLETS", "TABS", "CAPSULE", "CAP", "CAPSULES",
  "CREAM", "OINTMENT", "OINT", "GEL", "INHALER", "SPRAY", "NASAL", "NAS",
  "EYE", "EAR", "ORAL", "SOL", "SOLUTION", "SUSPENSION", "DROPS", "DROP",
  "OR", "EQUIV", "DOSE", "DOSES", "SPRAYS", "PUFF", "PUFFS", "PACK",
  "MG", "MCG", "ML", "GM", "HCL", "SODIUM", "CALCIUM", "MAGNESIUM",
  "BROMIDE", "OXALATE", "FUROATE", "SUCCINATE", "PROPANEDIOL",
  "PROLONGED", "RELEASE", "ORODISPERSIBLE", "CHEW", "CHEWABLE", "CR",
  "ACID", "LOT", "BATCH", "EXP", "EXPIRY", "DATE", "MFG", "MFD", "PROD",
  "MINIBOX", "PHARMACY", "BOX", "STORE", "KEEP", "OUT", "REACH", "CHILDREN",
  "EACH", "CONTAINS", "WITH", "FOR", "AND", "THE", "USE", "ONLY", "RESPIMAT",
  "ELLIPTA", "AEROSPHERE"
]);

function l2NormalizeSlice(arr, start, len, scale = 1) {
  let sumSq = 0;
  for (let i = start; i < start + len; i++) {
    sumSq += arr[i] * arr[i];
  }
  const norm = Math.sqrt(sumSq);
  if (norm > 1e-8) {
    const inv = scale / norm;
    for (let i = start; i < start + len; i++) {
      arr[i] *= inv;
    }
  }
}

/**
 * Downsample RGBA buffer to a 48x48 RGB grid and compute a 204-float
 * illumination-normalized visual descriptor + edge energy metric.
 */
export function computeVisualDescriptorFromRgba(rgba, width, height) {
  const N = DESC_GRID_SIZE;
  const rGrid = new Float32Array(N * N);
  const gGrid = new Float32Array(N * N);
  const bGrid = new Float32Array(N * N);
  const lumaGrid = new Float32Array(N * N);

  const scaleX = width / N;
  const scaleY = height / N;

  for (let gy = 0; gy < N; gy++) {
    const y0 = Math.floor(gy * scaleY);
    const y1 = Math.max(y0 + 1, Math.min(height, Math.floor((gy + 1) * scaleY)));
    for (let gx = 0; gx < N; gx++) {
      const x0 = Math.floor(gx * scaleX);
      const x1 = Math.max(x0 + 1, Math.min(width, Math.floor((gx + 1) * scaleX)));

      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let cnt = 0;
      for (let py = y0; py < y1; py++) {
        let idx = (py * width + x0) * 4;
        for (let px = x0; px < x1; px++) {
          rSum += rgba[idx];
          gSum += rgba[idx + 1];
          bSum += rgba[idx + 2];
          idx += 4;
          cnt++;
        }
      }
      const inv = cnt > 0 ? 1 / cnt : 0;
      const r = rSum * inv;
      const g = gSum * inv;
      const b = bSum * inv;
      const o = gy * N + gx;
      rGrid[o] = r;
      gGrid[o] = g;
      bGrid[o] = b;
      lumaGrid[o] = 0.299 * r + 0.587 * g + 0.114 * b;
    }
  }

  const descriptor = new Float32Array(DESC_DIM);

  // Sub-vector A (0..107): 6x6 spatial opponent-color & z-normalized luminance grid
  const cellLum = new Float32Array(36);
  const cellRg = new Float32Array(36);
  const cellBy = new Float32Array(36);
  let lumSum = 0;

  for (let cy = 0; cy < 6; cy++) {
    for (let cx = 0; cx < 6; cx++) {
      let rAcc = 0;
      let gAcc = 0;
      let bAcc = 0;
      let lAcc = 0;
      for (let dy = 0; dy < 8; dy++) {
        const y = cy * 8 + dy;
        for (let dx = 0; dx < 8; dx++) {
          const x = cx * 8 + dx;
          const idx = y * N + x;
          rAcc += rGrid[idx];
          gAcc += gGrid[idx];
          bAcc += bGrid[idx];
          lAcc += lumaGrid[idx];
        }
      }
      const meanR = rAcc / 64;
      const meanG = gAcc / 64;
      const meanB = bAcc / 64;
      const meanL = lAcc / 64;
      const cIdx = cy * 6 + cx;
      const denom = meanR + meanG + meanB + 16;
      cellLum[cIdx] = meanL;
      cellRg[cIdx] = (meanR - meanG) / denom;
      cellBy[cIdx] = (2 * meanB - meanR - meanG) / (2 * denom);
      lumSum += meanL;
    }
  }

  const lumMean = lumSum / 36;
  let lumVar = 0;
  for (let i = 0; i < 36; i++) {
    const d = cellLum[i] - lumMean;
    lumVar += d * d;
  }
  const lumStd = Math.sqrt(lumVar / 36) + 4;

  for (let cy = 0; cy < 6; cy++) {
    for (let cx = 0; cx < 6; cx++) {
      const cIdx = cy * 6 + cx;
      const isInner = cy >= 1 && cy <= 4 && cx >= 1 && cx <= 4;
      const w = isInner ? 1.35 : 0.65;
      const outIdx = cIdx * 3;
      descriptor[outIdx] = ((cellLum[cIdx] - lumMean) / lumStd) * w;
      descriptor[outIdx + 1] = cellRg[cIdx] * 2.2 * w;
      descriptor[outIdx + 2] = cellBy[cIdx] * 2.2 * w;
    }
  }
  l2NormalizeSlice(descriptor, 0, 108, Math.sqrt(0.45));

  // Sub-vector B (108..171): 4x4 spatial edge-orientation histogram (4 bins)
  let totalGrad = 0;
  let gradSamples = 0;

  for (let by = 0; by < 4; by++) {
    for (let bx = 0; bx < 4; bx++) {
      const isInnerBlock = by >= 1 && by <= 2 && bx >= 1 && bx <= 2;
      const w = isInnerBlock ? 1.25 : 0.85;
      const base = 108 + (by * 4 + bx) * 4;

      for (let dy = 0; dy < 12; dy++) {
        const y = by * 12 + dy;
        const ym = Math.max(0, y - 1);
        const yp = Math.min(N - 1, y + 1);
        for (let dx = 0; dx < 12; dx++) {
          const x = bx * 12 + dx;
          const xm = Math.max(0, x - 1);
          const xp = Math.min(N - 1, x + 1);

          const gx = lumaGrid[y * N + xp] - lumaGrid[y * N + xm];
          const gy = lumaGrid[yp * N + x] - lumaGrid[ym * N + x];
          const mag = Math.hypot(gx, gy);
          totalGrad += mag;
          gradSamples++;

          if (mag > 1) {
            let angle = Math.atan2(gy, gx) * (180 / Math.PI);
            if (angle < 0) angle += 180;
            if (angle >= 180) angle -= 180;
            const bin = Math.min(3, Math.floor((angle + 22.5) / 45) % 4);
            descriptor[base + bin] += mag * w;
          }
        }
      }
    }
  }
  const edgeEnergy = gradSamples > 0 ? totalGrad / gradSamples : 0;
  l2NormalizeSlice(descriptor, 108, 64, Math.sqrt(0.35));

  // Sub-vector C (172..203): Global chromaticity + chroma strength + normalized luma distribution
  const lumGlobalMean = lumMean;
  const lumGlobalStd = lumStd;

  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const idx = y * N + x;
      const isCenter = x >= 8 && x < N - 8 && y >= 8 && y < N - 8;
      const pw = isCenter ? 1.5 : 0.6;

      const r = rGrid[idx];
      const g = gGrid[idx];
      const b = bGrid[idx];
      const denom = r + g + b + 16;
      const rg = (r - g) / denom;
      const by = (2 * b - r - g) / (2 * denom);

      const chroma = Math.hypot(rg, by);
      let hueAngle = Math.atan2(by, rg); // -PI..PI
      if (hueAngle < 0) hueAngle += Math.PI * 2;
      const hueBin = Math.min(15, Math.floor((hueAngle / (Math.PI * 2)) * 16));
      descriptor[172 + hueBin] += chroma * pw;

      const satBin = Math.min(7, Math.floor(Math.min(0.999, chroma * 3.0) * 8));
      descriptor[188 + satBin] += pw;

      const zLum = (lumaGrid[idx] - lumGlobalMean) / lumGlobalStd;
      const clampedLum = Math.max(-2, Math.min(1.999, zLum));
      const lumBin = Math.min(7, Math.floor(((clampedLum + 2) / 4) * 8));
      descriptor[196 + lumBin] += pw;
    }
  }
  l2NormalizeSlice(descriptor, 172, 32, Math.sqrt(0.20));

  l2NormalizeSlice(descriptor, 0, DESC_DIM, 1.0);
  return { descriptor, edgeEnergy };
}

export function cosineSimilarity(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
  }
  return dot;
}

/**
 * Extract full-ROI and center-68% core visual descriptors from a canvas.
 */
export function extractCanvasDescriptorPair(canvas) {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const w = canvas.width;
  const h = canvas.height;
  if (!ctx || w < 16 || h < 16) {
    return { fullDesc: new Float32Array(DESC_DIM), coreDesc: new Float32Array(DESC_DIM), edgeEnergy: 0 };
  }

  const fullData = ctx.getImageData(0, 0, w, h);
  const full = computeVisualDescriptorFromRgba(fullData.data, w, h);

  const cw = Math.max(16, Math.round(w * 0.68));
  const ch = Math.max(16, Math.round(h * 0.68));
  const cx = Math.max(0, Math.round((w - cw) / 2));
  const cy = Math.max(0, Math.round((h - ch) / 2));
  const coreData = ctx.getImageData(cx, cy, cw, ch);
  const core = computeVisualDescriptorFromRgba(coreData.data, cw, ch);

  return {
    fullDesc: full.descriptor,
    coreDesc: core.descriptor,
    edgeEnergy: Math.max(full.edgeEnergy, core.edgeEnergy)
  };
}

/**
 * Compare live frame descriptor pair against all stored per-item reference descriptors.
 */
export function matchVisualDescriptorAgainstIndex(framePair, refIndex, eligibleCodesSet = null) {
  if (!framePair || framePair.edgeEnergy < 3.5 || !refIndex || refIndex.size === 0) {
    return null;
  }

  let best = null;
  let secondBest = null;

  for (const [itemCode, entries] of refIndex.entries()) {
    if (eligibleCodesSet && !eligibleCodesSet.has(itemCode)) continue;
    if (!Array.isArray(entries) || entries.length === 0) continue;

    let itemBestSim = -1;
    let extraAbove = 0;

    for (const entry of entries) {
      const s1 = cosineSimilarity(framePair.fullDesc, entry.fullDesc);
      const s2 = cosineSimilarity(framePair.coreDesc, entry.fullDesc);
      const s3 = cosineSimilarity(framePair.coreDesc, entry.coreDesc);
      const s = Math.max(s1, s2, s3);
      if (s > itemBestSim) itemBestSim = s;
      if (s >= 0.76) extraAbove++;
    }

    // Sub-linear consensus bonus when multiple saved photos of the same box agree
    const bonus = Math.min(0.025, Math.max(0, extraAbove - 1) * 0.012);
    const totalScore = Math.min(0.999, itemBestSim + bonus);

    const cand = { itemCode, score: totalScore, rawBest: itemBestSim };
    if (!best || cand.score > best.score) {
      secondBest = best;
      best = cand;
    } else if (!secondBest || cand.score > secondBest.score) {
      secondBest = cand;
    }
  }

  if (!best || best.score < 0.80) return null;

  const margin = secondBest ? best.score - secondBest.score : 1;
  if (best.score < 0.87 && secondBest && margin < 0.035) {
    return null;
  }

  return {
    itemCode: best.itemCode,
    score: Number(best.score.toFixed(4)),
    secondBestScore: secondBest ? Number(secondBest.score.toFixed(4)) : 0,
    matchSource: "REF_PHOTO"
  };
}

/**
 * Match a raw barcode payload or GTIN string against the medication database.
 */
export function matchDrugByGtin(rawBarcodeOrDigits, database, eligibleOnly = false) {
  if (!rawBarcodeOrDigits || !Array.isArray(database) || database.length === 0) return null;

  const rawText = String(rawBarcodeOrDigits).trim().toUpperCase();
  const norm14 = normalizeGtin14(rawText);

  const pool = eligibleOnly
    ? database.filter((item) => (item?.miniboxItem || "Yes") === "Yes")
    : database;

  // Prefer minibox items first even when searching full database
  const ordered = [...pool].sort((a, b) => {
    const ay = (a?.miniboxItem || "Yes") === "Yes" ? 0 : 1;
    const by = (b?.miniboxItem || "Yes") === "Yes" ? 0 : 1;
    return ay - by;
  });

  if (norm14) {
    for (const item of ordered) {
      const db14 = normalizeGtin14(item.gtin13);
      if (db14 && db14 === norm14) {
        return { item, matchSource: "BARCODE_GTIN" };
      }
    }
  }

  // Exact itemCode match for 1D Code128 warehouse/pack barcodes
  const cleanCode = rawText.replace(/[^A-Z0-9]/g, "");
  if (cleanCode.length >= 4) {
    for (const item of ordered) {
      if (item.itemCode && item.itemCode.toUpperCase() === cleanCode) {
        return { item, matchSource: "BARCODE_GTIN" };
      }
    }
  }

  return null;
}

function normalizeStrengthToken(num, unit) {
  const u = unit === "G" ? "G" : unit === "DOSE" || unit === "DOSES" ? "DOSE" : unit;
  return `${num}${u}`;
}

function extractStrengthTokens(upperText) {
  const tokens = new Set();
  const re = /\b(\d+(?:\.\d+)?)\s*(MG|MCG|ML|G|DOSE|DOSES)\b/g;
  let m;
  while ((m = re.exec(upperText)) !== null) {
    tokens.add(normalizeStrengthToken(m[1], m[2]));
  }
  return tokens;
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Identify a drug item from OCR text printed on the medication box.
 * Uses Brand, Item Code, active ingredient keywords, and strength disambiguation.
 */
export function matchDrugFromOcrText(rawText, eligibleItems) {
  const text = String(rawText || "").toUpperCase();
  if (!text.trim() || !Array.isArray(eligibleItems) || eligibleItems.length === 0) {
    return null;
  }

  // Normalize separator punctuation while preserving decimal dots in strengths (e.g. 27.5MCG, 0.4MG)
  const cleanText = text.replace(/[,:;()[\]/\\|+]+/g, " ");
  const textStrengths = extractStrengthTokens(cleanText);

  let best = null;
  let secondBest = null;

  for (const item of eligibleItems) {
    if (!item || !item.itemCode) continue;
    let score = 0;

    // 1) Item Code match (>=5 chars)
    const code = String(item.itemCode || "").trim().toUpperCase();
    if (code.length >= 5) {
      const reCode = new RegExp(`\\b${escapeRegExp(code)}\\b`);
      if (reCode.test(cleanText)) {
        score += 95;
      }
    }

    // 2) Brand match
    const brand = String(item.brand || "").trim().toUpperCase();
    let hasMainMatch = score >= 95;
    if (brand.length >= 4) {
      const reFullBrand = new RegExp(`\\b${escapeRegExp(brand)}\\b`);
      if (reFullBrand.test(cleanText)) {
        score += brand.includes(" ") ? 90 : 78;
        hasMainMatch = true;
      } else {
        const brandWords = brand
          .split(/\s+/)
          .filter((w) => w.length >= 5 && !PACKAGING_STOPWORDS.has(w));
        for (const bw of brandWords) {
          const reBw = new RegExp(`\\b${escapeRegExp(bw)}\\b`);
          if (reBw.test(cleanText)) {
            score += 72;
            hasMainMatch = true;
            break;
          }
        }
      }
    }

    // 3) Distinct Active Ingredient tokens from drugName
    const rawWords = String(item.drugName || "")
      .toUpperCase()
      .replace(/[^A-Z0-9. ]+/g, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 5 && !/^\d/.test(w) && !PACKAGING_STOPWORDS.has(w));

    const uniqueIngs = [...new Set(rawWords)];
    let ingHits = 0;
    for (const ing of uniqueIngs) {
      const reIng = new RegExp(`\\b${escapeRegExp(ing)}\\b`);
      if (reIng.test(cleanText)) {
        ingHits++;
        hasMainMatch = true;
        score += ingHits === 1 ? 68 : 25;
        if (ingHits >= 2) break;
      }
    }

    // 4) Strength / dose disambiguation bonus (crucial when e.g. 10mg vs 20mg share brand)
    if (hasMainMatch && textStrengths.size > 0) {
      const itemStrengths = extractStrengthTokens(String(item.drugName || "").toUpperCase());
      let matchedStrength = false;
      for (const st of itemStrengths) {
        if (textStrengths.has(st)) {
          matchedStrength = true;
          break;
        }
      }
      if (matchedStrength) {
        score += 22;
      }
    }

    if (score > 0) {
      const cand = { item, score };
      if (!best || cand.score > best.score) {
        secondBest = best;
        best = cand;
      } else if (!secondBest || cand.score > secondBest.score) {
        secondBest = cand;
      }
    }
  }

  if (!best || best.score < 68) return null;
  if (secondBest && best.score - secondBest.score < 8) {
    return null;
  }

  return {
    item: best.item,
    score: best.score,
    matchSource: "BOX_TEXT"
  };
}

/**
 * Persistent Reference Image Store backed by IndexedDB (with automatic in-memory fallback).
 */
class ReferenceImageStore {
  constructor() {
    this.db = null;
    this.useMemoryFallback = false;
    this.memoryRecords = new Map();
    this.refIndex = new Map(); // Map<itemCode, Array<{id, dataUrl, fullDesc: Float32Array, coreDesc: Float32Array, createdAt}>>
    this.initialized = false;
    this.initPromise = null;
  }

  async init() {
    if (this.initialized) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      if (typeof indexedDB === "undefined") {
        this.useMemoryFallback = true;
        this.initialized = true;
        return;
      }

      try {
        this.db = await new Promise((resolve, reject) => {
          const req = indexedDB.open(REF_DB_NAME, 1);
          req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(REF_STORE_NAME)) {
              db.createObjectStore(REF_STORE_NAME, { keyPath: "itemCode" });
            }
          };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error || new Error("Failed to open IndexedDB"));
        });

        const allRecords = await new Promise((resolve, reject) => {
          const tx = this.db.transaction(REF_STORE_NAME, "readonly");
          const store = tx.objectStore(REF_STORE_NAME);
          const req = store.getAll();
          req.onsuccess = () => resolve(req.result || []);
          req.onerror = () => reject(req.error);
        });

        this.refIndex.clear();
        for (const rec of allRecords) {
          if (!rec || !rec.itemCode || !Array.isArray(rec.images)) continue;
          const hydrated = rec.images
            .slice(0, MAX_REF_IMAGES_PER_ITEM)
            .map((img) => ({
              id: img.id,
              dataUrl: img.dataUrl,
              fullDesc: new Float32Array(img.fullDesc || []),
              coreDesc: new Float32Array(img.coreDesc || []),
              createdAt: img.createdAt || 0
            }))
            .filter((img) => img.fullDesc.length === DESC_DIM && img.coreDesc.length === DESC_DIM);

          if (hydrated.length > 0) {
            this.refIndex.set(rec.itemCode, hydrated);
          }
        }
      } catch (e) {
        console.warn("IndexedDB unavailable, falling back to memory store:", e);
        this.useMemoryFallback = true;
      }

      this.initialized = true;
    })();

    try {
      await this.initPromise;
    } finally {
      this.initPromise = null;
    }
  }

  getCount(itemCode) {
    const code = String(itemCode || "").trim().toUpperCase();
    return (this.refIndex.get(code) || []).length;
  }

  getTotalPhotoCount() {
    let total = 0;
    for (const list of this.refIndex.values()) {
      total += list.length;
    }
    return total;
  }

  getImages(itemCode) {
    const code = String(itemCode || "").trim().toUpperCase();
    return [...(this.refIndex.get(code) || [])];
  }

  getRefIndex() {
    return this.refIndex;
  }

  async _persistItem(code, entries) {
    if (entries.length === 0) {
      this.refIndex.delete(code);
    } else {
      this.refIndex.set(code, entries);
    }

    if (this.useMemoryFallback || !this.db) {
      if (entries.length === 0) this.memoryRecords.delete(code);
      else this.memoryRecords.set(code, entries);
      return;
    }

    await new Promise((resolve, reject) => {
      const tx = this.db.transaction(REF_STORE_NAME, "readwrite");
      const store = tx.objectStore(REF_STORE_NAME);
      if (entries.length === 0) {
        store.delete(code);
      } else {
        store.put({
          itemCode: code,
          images: entries.map((img) => ({
            id: img.id,
            dataUrl: img.dataUrl,
            fullDesc: Array.from(img.fullDesc),
            coreDesc: Array.from(img.coreDesc),
            createdAt: img.createdAt
          }))
        });
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error("IndexedDB write failed"));
    });
  }

  /**
   * Add a reference photo from an HTMLImageElement, HTMLCanvasElement, or HTMLVideoElement.
   */
  async addImageFromSource(itemCode, source) {
    await this.init();
    const code = String(itemCode || "").trim().toUpperCase();
    if (!code) throw new Error("Item Code is required before saving reference photos.");

    const existing = this.getImages(code);
    if (existing.length >= MAX_REF_IMAGES_PER_ITEM) {
      throw new Error(`Maximum ${MAX_REF_IMAGES_PER_ITEM} reference photos reached for ${code}.`);
    }

    const srcW = source.naturalWidth || source.videoWidth || source.width;
    const srcH = source.naturalHeight || source.videoHeight || source.height;
    if (!srcW || !srcH) throw new Error("Invalid image source dimensions.");

    const maxSide = 360;
    const scale = Math.min(1, maxSide / Math.max(srcW, srcH));
    const dstW = Math.max(32, Math.round(srcW * scale));
    const dstH = Math.max(32, Math.round(srcH * scale));

    const canvas = document.createElement("canvas");
    canvas.width = dstW;
    canvas.height = dstH;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, dstW, dstH);
    ctx.drawImage(source, 0, 0, dstW, dstH);

    const dataUrl = canvas.toDataURL("image/jpeg", 0.8);
    const { fullDesc, coreDesc } = extractCanvasDescriptorPair(canvas);

    const entry = {
      id: `ref_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      dataUrl,
      fullDesc,
      coreDesc,
      createdAt: Date.now()
    };

    const next = [...existing, entry];
    await this._persistItem(code, next);
    return entry;
  }

  /**
   * Pure-JS entry point for Node unit tests without DOM canvas.
   */
  async addPrecomputedImageForTest(itemCode, { dataUrl = "data:image/jpeg;base64,", rgba, width, height }) {
    await this.init();
    const code = String(itemCode || "").trim().toUpperCase();
    if (!code) throw new Error("Item Code is required.");

    const existing = this.getImages(code);
    if (existing.length >= MAX_REF_IMAGES_PER_ITEM) {
      throw new Error(`Maximum ${MAX_REF_IMAGES_PER_ITEM} reference photos reached for ${code}.`);
    }

    const { descriptor } = computeVisualDescriptorFromRgba(rgba, width, height);
    const entry = {
      id: `ref_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      dataUrl,
      fullDesc: descriptor,
      coreDesc: descriptor,
      createdAt: Date.now()
    };
    const next = [...existing, entry];
    await this._persistItem(code, next);
    return entry;
  }

  async removeImage(itemCode, imageId) {
    await this.init();
    const code = String(itemCode || "").trim().toUpperCase();
    const existing = this.getImages(code);
    const next = existing.filter((img) => img.id !== imageId);
    await this._persistItem(code, next);
  }

  async clearImages(itemCode) {
    await this.init();
    const code = String(itemCode || "").trim().toUpperCase();
    if (!code) return;
    await this._persistItem(code, []);
  }

  async renameItemCode(oldCode, newCode) {
    await this.init();
    const oldKey = String(oldCode || "").trim().toUpperCase();
    const newKey = String(newCode || "").trim().toUpperCase();
    if (!oldKey || !newKey || oldKey === newKey) return;

    const oldEntries = this.getImages(oldKey);
    if (oldEntries.length === 0) return;

    const targetEntries = this.getImages(newKey);
    const merged = [...targetEntries, ...oldEntries].slice(0, MAX_REF_IMAGES_PER_ITEM);
    await this._persistItem(newKey, merged);
    await this._persistItem(oldKey, []);
  }
}

export const RefImageStore = new ReferenceImageStore();
