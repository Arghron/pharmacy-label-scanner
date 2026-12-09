/**
 * Offline Camera & Tesseract.js OCR Engine Controller + Cross-Browser ZXing 2D Decoder
 * Uses strictly local vendor/tesseract and vendor/zxing assets (zero CDN requests).
 * Includes:
 *  - Dictionary/Number DAWG disabled for pharmaceutical alphanumeric batch codes
 *  - Stage 2 tight-crop grayscale PSM 7 verification + symbol ambiguity alternatives
 *  - Native BarcodeDetector + offline ZXing GS1 DataMatrix / QR fast path
 */
import {
  cropAndRotateCanvas,
  cropWordForSingleLineOcr,
  preprocessForOcr,
  loadImageFile
} from "./image-preprocess.js";
import {
  cleanBatchToken,
  findDateCandidates,
  parsePharmaceuticalOcr
} from "./ocr-parser.js";
import { isValidMod10, normalizeGtin14 } from "./barcode-engine.js";
import { paddleOcrEngine } from "./paddle-ocr-engine.js";

class OfflineOcrEngine {
  constructor() {
    this.worker = null;
    this.currentLangs = null;
    this.initializing = null;
    this._mutex = Promise.resolve();
  }

  _enqueue(fn) {
    const run = this._mutex.then(fn, fn);
    this._mutex = run.catch(() => {});
    return run;
  }

  async ensureWorker(langs = "eng", onProgress = null) {
    if (typeof window === "undefined" || !window.Tesseract) {
      throw new Error("Offline Tesseract engine script not loaded.");
    }

    if (this.worker && this.currentLangs === langs) {
      return this.worker;
    }

    if (this.initializing) {
      await this.initializing;
      if (this.worker && this.currentLangs === langs) return this.worker;
    }

    const doInit = async () => {
      if (this.worker) {
        try {
          await this.worker.terminate();
        } catch (e) {
          // ignore cleanup failure
        }
        this.worker = null;
        this.currentLangs = null;
      }

      const baseHref = new URL(".", window.location.href).href;
      const worker = await window.Tesseract.createWorker(
        langs,
        1,
        {
          workerPath: new URL("vendor/tesseract/worker.min.js", baseHref).href,
          corePath: new URL("vendor/tesseract/", baseHref).href,
          langPath: new URL("vendor/tesseract/lang/", baseHref).href,
          gzip: true,
          cacheMethod: "write",
          logger: (m) => {
            if (typeof onProgress === "function" && m) {
              onProgress(m);
            }
          }
        },
        {
          load_system_dawg: "0",
          load_freq_dawg: "0",
          load_number_dawg: "0"
        }
      );

      this.worker = worker;
      this.currentLangs = langs;
      return worker;
    };

    this.initializing = doInit();
    try {
      return await this.initializing;
    } finally {
      this.initializing = null;
    }
  }

  async recognizeCanvas(canvas, langs = "eng", onProgress = null) {
    return this._enqueue(async () => {
      const worker = await this.ensureWorker(langs, onProgress);
      const { data } = await worker.recognize(canvas);
      return data;
    });
  }

  /**
   * Single-line high-precision OCR pass (PSM 7 + symbol choices) on a tight word crop.
   * Restores PSM 3 immediately afterward.
   */
  async recognizeSingleLine(canvas, langs = "eng") {
    return this._enqueue(async () => {
      const worker = await this.ensureWorker(langs);
      const params = {
        tessedit_pageseg_mode: "7",
        lstm_choice_mode: "2"
      };
      try {
        await worker.setParameters(params);
        const { data } = await worker.recognize(canvas);
        return data;
      } finally {
        try {
          await worker.setParameters({
            tessedit_pageseg_mode: "3",
            lstm_choice_mode: "0"
          });
        } catch (e) {
          // ignore restore error
        }
      }
    });
  }

  async terminate() {
    if (this.worker) {
      await this.worker.terminate();
      this.worker = null;
      this.currentLangs = null;
    }
  }
}

export const ocrEngine = new OfflineOcrEngine();

/**
 * Sequential GS1 Element String Parser for FNC1 / Group-Separator (\x1d) barcode payloads
 * (e.g. "]d201048951603006801727110910Z010907\x1d21104955960440").
 */
export function parseGs1ElementString(rawBarcode) {
  const raw = String(rawBarcode || "").trim();
  if (!raw) return null;

  // HRI parenthesized format e.g. (01)...(17)...(10)...(21)...
  if (raw.includes("(17)") || raw.includes("(10)")) {
    const parsed = parsePharmaceuticalOcr(raw);
    if (parsed.lot || parsed.expiryYymmdd || parsed.gtinFound) {
      return { ...parsed, layoutDetected: "GS1_2D_DECODED" };
    }
  }

  // Strip AIM symbology identifier (]d2, ]Q3, ]C1, etc.) and leading FNC1/GS
  const s = raw.replace(/^\]\w\d/, "").replace(/^[\u001d|]+/, "");
  if (!/^01\d{14}/.test(s) && !/^17\d{6}/.test(s)) return null;

  let pos = 0;
  let gtinFound = "";
  let expYymmdd = "";
  let mfgYymmdd = "";
  let lot = "";
  let snIgnored = "";

  const readVar = (start) => {
    let end = start;
    while (end < s.length && s[end] !== "\u001d" && s[end] !== "|") {
      end++;
    }
    return { val: s.slice(start, end), nextPos: end < s.length ? end + 1 : end };
  };

  let guard = 0;
  while (pos < s.length && guard < 16) {
    guard++;
    while (pos < s.length && (s[pos] === "\u001d" || s[pos] === "|")) pos++;
    if (pos >= s.length) break;

    if (s.startsWith("01", pos) && pos + 16 <= s.length) {
      gtinFound = s.slice(pos + 2, pos + 16);
      pos += 16;
    } else if (s.startsWith("17", pos) && pos + 8 <= s.length) {
      expYymmdd = s.slice(pos + 2, pos + 8);
      pos += 8;
    } else if (s.startsWith("11", pos) && pos + 8 <= s.length) {
      mfgYymmdd = s.slice(pos + 2, pos + 8);
      pos += 8;
    } else if (s.startsWith("10", pos)) {
      const { val, nextPos } = readVar(pos + 2);
      lot = cleanBatchToken(val);
      pos = nextPos;
    } else if (s.startsWith("21", pos)) {
      const { val, nextPos } = readVar(pos + 2);
      snIgnored = val.trim().toUpperCase().slice(0, 24);
      pos = nextPos;
    } else {
      break;
    }
  }

  const hriParts = [];
  if (gtinFound) hriParts.push(`(01)${gtinFound}`);
  if (mfgYymmdd) hriParts.push(`(11)${mfgYymmdd}`);
  if (expYymmdd) hriParts.push(`(17)${expYymmdd}`);
  if (lot) hriParts.push(`(10)${lot}`);
  if (snIgnored) hriParts.push(`(21)${snIgnored}`);

  if (hriParts.length === 0) return null;
  const parsed = parsePharmaceuticalOcr(hriParts.join(" "));
  return {
    ...parsed,
    gtinFound: gtinFound || parsed.gtinFound,
    snIgnored: snIgnored || parsed.snIgnored,
    layoutDetected: "GS1_2D_DECODED",
    rawText: `2D Barcode: ${raw}`
  };
}

let zxingModuleReadyPromise = null;

async function ensureLocalZXingWasm() {
  if (typeof window === "undefined" || !window.ZXingWASM) return null;
  if (!zxingModuleReadyPromise) {
    const baseHref = new URL(".", window.location.href).href;
    zxingModuleReadyPromise = window.ZXingWASM.prepareZXingModule({
      overrides: {
        locateFile: (p) => new URL(`vendor/zxing/${p}`, baseHref).href
      }
    }).catch((err) => {
      zxingModuleReadyPromise = null;
      throw err;
    });
  }
  await zxingModuleReadyPromise;
  return window.ZXingWASM;
}

/**
 * Fast multi-format 1D + 2D barcode scanner for live & static frames.
 * Extracts:
 *  - gs1Parsed (if 2D DataMatrix/QR/GS1-128 contains Lot/Expiry/GTIN)
 *  - gtin14Found (normalized 14-digit GTIN from 1D EAN-13/UPC-A or 2D (01))
 *  - rawTexts (all decoded strings for Item Code / lookup fallback)
 */
export async function scanBarcodesFast(canvas, options = {}) {
  const empty = { gs1Parsed: null, gtin14Found: "", rawTexts: [] };
  if (typeof window === "undefined" || !canvas || canvas.width < 16 || canvas.height < 16) {
    return empty;
  }

  const rawTexts = [];
  let gs1Parsed = null;
  let gtin14Found = "";

  const inspectRawValue = (rawVal) => {
    const text = String(rawVal || "").trim();
    if (!text) return;
    if (!rawTexts.includes(text)) rawTexts.push(text);

    const parsed = parseGs1ElementString(text);
    if (parsed) {
      if (!gs1Parsed && (parsed.lot || parsed.expiryYymmdd)) {
        gs1Parsed = parsed;
      }
      if (!gtin14Found && parsed.gtinFound) {
        const g = normalizeGtin14(parsed.gtinFound);
        if (g) gtin14Found = g;
      }
    }

    if (!gtin14Found) {
      const digitsOnly = text.replace(/\D/g, "");
      if (digitsOnly.length >= 12 && digitsOnly.length <= 14 && isValidMod10(digitsOnly)) {
        gtin14Found = normalizeGtin14(digitsOnly);
      }
    }
  };

  // 1) Offline zxing-wasm C++ WASM reader (1D + 2D)
  if (window.ZXingWASM && typeof window.ZXingWASM.readBarcodesFromImageData === "function") {
    try {
      const zxing = await ensureLocalZXingWasm();
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (zxing && ctx) {
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const results = await zxing.readBarcodesFromImageData(imageData, {
          formats: ["DataMatrix", "QRCode", "EAN_13", "EAN_8", "UPC_A", "UPC_E", "Code128"],
          tryHarder: true,
          tryRotate: true,
          tryInvert: Boolean(options.tryInvert),
          maxNumberOfSymbols: 4
        });
        for (const res of results) {
          inspectRawValue(res?.text);
        }
      }
    } catch (e) {
      // Fall through to native BarcodeDetector
    }
  }

  // 2) Native BarcodeDetector fallback if needed
  if ((!gs1Parsed || !gtin14Found) && "BarcodeDetector" in window) {
    try {
      const detector = new window.BarcodeDetector({
        formats: ["data_matrix", "qr_code", "ean_13", "ean_8", "upc_a", "upc_e", "code_128"]
      });
      const hits = await detector.detect(canvas);
      for (const hit of hits) {
        inspectRawValue(hit?.rawValue);
      }
    } catch (e) {
      // Ignore unsupported detector error
    }
  }

  return { gs1Parsed, gtin14Found, rawTexts };
}

/**
 * Decode GS1 DataMatrix / QR / Code128 from canvas using:
 * 1) Offline zxing-wasm C++ WASM reader (decodes tilted/small DataMatrix in <20ms), then
 * 2) Native BarcodeDetector fallback.
 */
export async function tryDetectGs1Barcode(canvas) {
  const { gs1Parsed, gtin14Found } = await scanBarcodesFast(canvas, { tryInvert: true });
  if (gs1Parsed && (gs1Parsed.lot || gs1Parsed.expiryYymmdd)) {
    return {
      ...gs1Parsed,
      gtinFound: gs1Parsed.gtinFound || gtin14Found
    };
  }
  return null;
}

/**
 * Sample a 64x48 luma grid from a live video ROI canvas to measure:
 *  - motionScore: average pixel diff vs previous frame (lower = steadier)
 *  - edgeActivity: average local spatial gradient (rejects blank/lens-covered frames)
 */
export function computeFrameMotionState(canvas, prevLuma = null) {
  const gw = 64;
  const gh = 48;
  const small = document.createElement("canvas");
  small.width = gw;
  small.height = gh;
  const sctx = small.getContext("2d", { willReadFrequently: true });
  sctx.drawImage(canvas, 0, 0, gw, gh);
  const data = sctx.getImageData(0, 0, gw, gh).data;

  const luma = new Uint8Array(gw * gh);
  for (let i = 0, p = 0; i < luma.length; i++, p += 4) {
    luma[i] = Math.round(0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]);
  }

  let motionSum = 0;
  if (prevLuma && prevLuma.length === luma.length) {
    for (let i = 0; i < luma.length; i++) {
      motionSum += Math.abs(luma[i] - prevLuma[i]);
    }
  }
  const motionScore = prevLuma ? motionSum / luma.length : 0;

  let edgeSum = 0;
  let edgeCnt = 0;
  for (let y = 0; y < gh - 1; y++) {
    for (let x = 0; x < gw - 1; x++) {
      const idx = y * gw + x;
      edgeSum += Math.abs(luma[idx] - luma[idx + 1]) + Math.abs(luma[idx] - luma[idx + gw]);
      edgeCnt += 2;
    }
  }
  const edgeActivity = edgeCnt > 0 ? edgeSum / edgeCnt : 0;

  return { luma, motionScore, edgeActivity };
}

/**
 * Snappy single-pass live OCR tick for auto-recognition.
 * Uses PaddleOCR (PP-OCRv6 Tiny ONNX) as primary engine, with Tesseract fallback.
 */
export async function runFastLiveOcrTick(roiCanvas, options = {}) {
  const { langs = "eng", needLotVerify = true } = options;
  const maxSide = Math.max(roiCanvas.width, roiCanvas.height);
  const scaled = maxSide > 960 ? cropAndRotateCanvas(roiCanvas, null, 0, 960) : roiCanvas;

  // Primary: Neural PaddleOCR on clean RGB image (fast, accurate on Z/7/2 + EN/Chinese)
  if (paddleOcrEngine.isAvailable()) {
    try {
      const res = await paddleOcrEngine.recognizeCanvas(scaled);
      const parsed = parsePharmaceuticalOcr(res.text || "", { words: res.words });
      return {
        parsed,
        rawText: res.text || "",
        engineUsed: "paddle"
      };
    } catch (e) {
      // Fall through to Tesseract fallback if Paddle failed to init
    }
  }

  // Fallback: Offline Tesseract LSTM + Stage 2 PSM 7 Lot refine
  const pass1 = preprocessForOcr(scaled, "contrast");
  const data = await ocrEngine.recognizeCanvas(pass1, langs);
  let parsed = parsePharmaceuticalOcr(data.text || "", { words: data.words });

  if (needLotVerify && parsed.lot && parsed.lotWordBbox) {
    parsed = await refineLotCandidate(scaled, parsed, langs, null);
  }

  return {
    parsed,
    rawText: data.text || "",
    engineUsed: "tesseract"
  };
}

/**
 * Reconstruct a batch/lot token from Tesseract's raw LSTM per-symbol softmax
 * choices (symbols[].choices[0]), bypassing word-level numeric overrides that
 * can turn 'Z' into '2' even when LSTM prefers 'Z' at 86% vs '2' at 36%.
 */
export function reconstructLotFromSymbols(symbols, fallbackText = "") {
  const fallbackClean = cleanBatchToken(fallbackText);
  if (!Array.isArray(symbols) || symbols.length === 0) return fallbackClean;

  const chars = [];
  for (const sym of symbols) {
    if (!sym) continue;
    let chosen = String(sym.text || "");
    if (Array.isArray(sym.choices) && sym.choices.length > 0) {
      let bestChoice = null;
      for (const ch of sym.choices) {
        const t = String(ch.text || "").trim();
        if (/^[A-Za-z0-9\-/.]$/.test(t)) {
          if (!bestChoice || (Number(ch.confidence) || 0) > (Number(bestChoice.confidence) || 0)) {
            bestChoice = ch;
          }
        }
      }
      if (bestChoice && (Number(bestChoice.confidence) || 0) >= 40) {
        chosen = String(bestChoice.text).trim();
      }
    }
    if (/^[A-Za-z0-9\-/.]$/.test(chosen)) {
      chars.push(chosen);
    }
  }

  const reconstructed = cleanBatchToken(chars.join(""));
  if (reconstructed && reconstructed.length >= 3) {
    return reconstructed;
  }
  return fallbackClean;
}

/**
 * Build up to 3 plausible alternative Lot strings when Tesseract symbol choices
 * have close runner-ups (e.g. Z vs 2, 0 vs O, 5 vs S, 8 vs B).
 */
export function buildSymbolAlternatives(symbols, primaryLot, maxAlts = 3) {
  if (!Array.isArray(symbols) || !primaryLot) return [];
  const baseChars = symbols.map((s) => {
    const topChoice = Array.isArray(s?.choices) && s.choices[0]?.text ? s.choices[0].text : s?.text;
    return String(topChoice || "").trim().toUpperCase();
  });
  if (baseChars.length < 2) return [];

  const alts = [];
  const seen = new Set([primaryLot.toUpperCase()]);

  for (let i = 0; i < symbols.length; i++) {
    const sym = symbols[i];
    if (!sym || !Array.isArray(sym.choices) || sym.choices.length < 2) continue;
    const topConf = Number(sym.choices[0].confidence) || Number(sym.confidence) || 0;

    for (let c = 1; c < sym.choices.length; c++) {
      const choice = sym.choices[c];
      const ch = String(choice.text || "").trim().toUpperCase();
      const chConf = Number(choice.confidence) || 0;
      if (!/^[A-Z0-9]$/.test(ch)) continue;
      if (ch === baseChars[i]) continue;
      if (topConf - chConf > 25 && chConf < 35) continue;

      const mutated = [...baseChars];
      mutated[i] = ch;
      const cand = cleanBatchToken(mutated.join(""));
      if (cand && !seen.has(cand) && findDateCandidates(cand).length === 0) {
        seen.add(cand);
        alts.push(cand);
        if (alts.length >= maxAlts) return alts;
      }
    }
  }
  return alts;
}

/**
 * Stage 2: Tight-crop the detected Lot word from the clean un-binarized canvas,
 * upscale to ~60px tall in grayscale, and re-read via PSM 7 single-line OCR.
 */
async function refineLotCandidate(croppedCanvas, parsed, langs, onStatus) {
  if (!parsed || !parsed.lot || !parsed.lotWordBbox) return parsed;
  try {
    if (typeof onStatus === "function") {
      onStatus("Verifying Lot/Batch characters (PSM 7)...", 0.88);
    }
    const tightCanvas = cropWordForSingleLineOcr(croppedCanvas, parsed.lotWordBbox, 60);
    if (!tightCanvas) return parsed;

    const singleData = await ocrEngine.recognizeSingleLine(tightCanvas, langs);
    const wordTextClean = cleanBatchToken(singleData.text || "");
    const refined = reconstructLotFromSymbols(singleData.symbols, singleData.text || "");
    const orig = parsed.lot;

    let finalLot = orig;
    if (refined && refined.length >= 3 && findDateCandidates(refined).length === 0) {
      finalLot = refined;
    }

    const alts = buildSymbolAlternatives(singleData.symbols, finalLot, 3);
    if (wordTextClean && wordTextClean !== finalLot && !alts.includes(wordTextClean)) {
      alts.unshift(wordTextClean);
    }
    if (orig && orig !== finalLot && !alts.includes(orig)) {
      alts.unshift(orig);
    }

    return {
      ...parsed,
      lot: finalLot,
      lotAlternatives: alts.slice(0, 3),
      rawText: [
        parsed.rawText,
        `--- LOT VERIFY (PSM 7) ---\nword=${(singleData.text || "").trim()} | symbols=${refined}`
      ]
        .filter(Boolean)
        .join("\n")
    };
  } catch (e) {
    return parsed;
  }
}

/**
 * Multi-pass OCR pipeline:
 * 1) Try native BarcodeDetector / offline ZXing GS1 2D decode first (<20ms)
 * 2) Run Neural PaddleOCR (PP-OCRv6 Tiny via ONNX Runtime Web) on clean RGB / adjusted image
 * 3) Fallback to Tesseract.js (illumination-normalized + Bradley-Roth + PSM 7) only if needed
 */
export async function runSmartPharmaOcr(croppedCanvas, options = {}) {
  const {
    langs = "eng",
    preprocessMode = "contrast",
    onStatus = null
  } = options;

  const notify = (msg, pct) => {
    if (typeof onStatus === "function") onStatus(msg, pct);
  };

  // Fast path: 2D GS1 DataMatrix / QR decode directly from image
  const barcodeHit = await tryDetectGs1Barcode(croppedCanvas);
  if (barcodeHit && barcodeHit.lot && barcodeHit.expiryYymmdd) {
    notify("Decoded GS1 2D barcode directly", 1);
    return {
      parsed: barcodeHit,
      processedCanvas: croppedCanvas,
      rawText: barcodeHit.rawText,
      engineUsed: "gs1_2d"
    };
  }

  // Priority #2: Offline Neural PaddleOCR
  if (paddleOcrEngine.isAvailable()) {
    try {
      // PaddleOCR prefers clean RGB by default; honor invert / binary / dotmatrix when explicitly chosen
      const paddleInput =
        preprocessMode === "invert" || preprocessMode === "binary" || preprocessMode === "dotmatrix"
          ? preprocessForOcr(croppedCanvas, preprocessMode)
          : croppedCanvas;

      const paddleRes = await paddleOcrEngine.recognizeCanvas(paddleInput, notify);
      const parsedPaddle = parsePharmaceuticalOcr(paddleRes.text || "", { words: paddleRes.words });

      if (barcodeHit) {
        parsedPaddle.gtinFound = parsedPaddle.gtinFound || barcodeHit.gtinFound;
        parsedPaddle.snIgnored = parsedPaddle.snIgnored || barcodeHit.snIgnored;
      }

      if (parsedPaddle.lot || parsedPaddle.expiryYymmdd) {
        notify("PaddleOCR Complete", 1);
        return {
          parsed: parsedPaddle,
          processedCanvas: paddleInput,
          rawText: parsedPaddle.rawText,
          engineUsed: "paddle"
        };
      }
    } catch (e) {
      // Fall back cleanly to Tesseract below
    }
  }

  notify("Normalizing lighting & preprocessing...", 0.1);
  const pass1Canvas = preprocessForOcr(croppedCanvas, preprocessMode);

  notify(`Running offline Tesseract fallback (${langs})...`, 0.25);
  const data1 = await ocrEngine.recognizeCanvas(pass1Canvas, langs, (m) => {
    if (m.status === "recognizing text" && typeof m.progress === "number") {
      notify("Recognizing text (Pass 1)...", 0.25 + m.progress * 0.45);
    } else if (m.status) {
      notify(m.status, 0.2);
    }
  });

  let parsed = parsePharmaceuticalOcr(data1.text || "", { words: data1.words });
  let finalCanvas = pass1Canvas;

  // Auto Pass 2 with local adaptive binarization if missing Lot or Expiry
  if ((!parsed.lot || !parsed.expiryYymmdd) && preprocessMode === "contrast") {
    notify("Refining with local adaptive binarization (Pass 2)...", 0.72);
    const pass2Canvas = preprocessForOcr(croppedCanvas, "binary");
    const data2 = await ocrEngine.recognizeCanvas(pass2Canvas, langs);
    const parsed2 = parsePharmaceuticalOcr(data2.text || "", { words: data2.words });

    const useLot2 = !parsed.lot && Boolean(parsed2.lot);
    const useExp2 = !parsed.expiryYymmdd && Boolean(parsed2.expiryYymmdd);

    const merged = {
      ...parsed,
      lot: parsed.lot || parsed2.lot,
      lotWordBbox: parsed.lot ? parsed.lotWordBbox : parsed2.lotWordBbox,
      expiryDisplay: parsed.expiryDisplay || parsed2.expiryDisplay,
      expiryYymmdd: parsed.expiryYymmdd || parsed2.expiryYymmdd,
      expiryIso: parsed.expiryIso || parsed2.expiryIso,
      expirySource: parsed.expirySource || parsed2.expirySource,
      endOfMonthApplied: parsed.expiryYymmdd ? parsed.endOfMonthApplied : parsed2.endOfMonthApplied,
      mfgIgnored: parsed.mfgIgnored || parsed2.mfgIgnored,
      snIgnored: parsed.snIgnored || parsed2.snIgnored,
      gtinFound: parsed.gtinFound || parsed2.gtinFound,
      layoutDetected:
        parsed.lot && parsed.expiryYymmdd
          ? parsed.layoutDetected
          : parsed2.lot && parsed2.expiryYymmdd
            ? parsed2.layoutDetected
            : `${parsed.layoutDetected}+BIN`,
      rawText: [parsed.rawText, "--- PASS 2 (ADAPTIVE BINARY) ---", parsed2.rawText].filter(Boolean).join("\n")
    };

    if (merged.lot && merged.expiryYymmdd) {
      merged.confidence = merged.layoutDetected === "UNLABELED_POSITIONAL" ? "MEDIUM" : "HIGH";
    } else if (merged.lot || merged.expiryYymmdd) {
      merged.confidence = "PARTIAL";
    }

    if (useLot2 || useExp2) {
      finalCanvas = pass2Canvas;
    }
    parsed = merged;
  }

  // Stage 2: Tight-crop PSM 7 single-line verification of Lot on clean grayscale image
  parsed = await refineLotCandidate(croppedCanvas, parsed, langs, notify);

  // Merge any partial barcode metadata if 2D decode caught GTIN/SN
  if (barcodeHit) {
    parsed.gtinFound = parsed.gtinFound || barcodeHit.gtinFound;
    parsed.snIgnored = parsed.snIgnored || barcodeHit.snIgnored;
  }

  notify("OCR Complete", 1);
  return {
    parsed,
    processedCanvas: finalCanvas,
    rawText: parsed.rawText,
    engineUsed: "tesseract"
  };
}

/**
 * Live WebRTC Camera Helper (supports rear smartphone camera & PC webcam)
 */
export class CameraController {
  constructor(videoEl) {
    this.videoEl = videoEl;
    this.stream = null;
    this.track = null;
    this.torchOn = false;
  }

  async start(facingMode = "environment") {
    this.stop();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error("Live camera API requires HTTPS or localhost. Use 'Take Photo / Upload' instead.");
    }

    const constraints = {
      audio: false,
      video: {
        facingMode: { ideal: facingMode },
        width: { ideal: 1920 },
        height: { ideal: 1080 }
      }
    };

    this.stream = await navigator.mediaDevices.getUserMedia(constraints);
    this.videoEl.srcObject = this.stream;
    await this.videoEl.play();
    this.track = this.stream.getVideoTracks()[0] || null;
    this.torchOn = false;
    return this.getCapabilities();
  }

  getCapabilities() {
    if (!this.track || typeof this.track.getCapabilities !== "function") {
      return { torch: false, zoom: null };
    }
    const caps = this.track.getCapabilities();
    return {
      torch: Boolean(caps.torch),
      zoom: caps.zoom ? { min: caps.zoom.min, max: caps.zoom.max, step: caps.zoom.step || 0.1 } : null
    };
  }

  async setTorch(enable) {
    if (!this.track) return false;
    try {
      await this.track.applyConstraints({ advanced: [{ torch: Boolean(enable) }] });
      this.torchOn = Boolean(enable);
      return true;
    } catch (e) {
      return false;
    }
  }

  async setZoom(value) {
    if (!this.track) return false;
    try {
      await this.track.applyConstraints({ advanced: [{ zoom: Number(value) }] });
      return true;
    } catch (e) {
      return false;
    }
  }

  isReady() {
    return Boolean(
      this.stream &&
      this.videoEl &&
      this.videoEl.readyState >= 2 &&
      this.videoEl.videoWidth > 0 &&
      this.videoEl.videoHeight > 0
    );
  }

  captureRoi(roiFraction = { x: 0.08, y: 0.25, w: 0.84, h: 0.5 }, rotationDeg = 0, maxDim = 1400) {
    const vw = this.videoEl.videoWidth;
    const vh = this.videoEl.videoHeight;
    if (!vw || !vh) throw new Error("Camera video frame not ready yet.");

    const rect = {
      x: vw * roiFraction.x,
      y: vh * roiFraction.y,
      width: vw * roiFraction.w,
      height: vh * roiFraction.h
    };
    return cropAndRotateCanvas(this.videoEl, rect, rotationDeg, maxDim);
  }

  stop() {
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
      this.track = null;
      this.torchOn = false;
    }
    if (this.videoEl) {
      this.videoEl.srcObject = null;
    }
  }
}

export { cropAndRotateCanvas, cropWordForSingleLineOcr, loadImageFile };
