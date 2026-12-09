/**
 * Offline Camera & Tesseract.js OCR Engine Controller
 * Uses strictly local vendor/tesseract assets (zero CDN requests).
 * Supports live WebRTC camera (with torch, zoom, ROI frame) AND native mobile
 * camera/photo capture (<input type="file" capture="environment">).
 */
import { cropAndRotateCanvas, preprocessForOcr, loadImageFile } from "./image-preprocess.js";
import { parsePharmaceuticalOcr } from "./ocr-parser.js";

class OfflineOcrEngine {
  constructor() {
    this.worker = null;
    this.currentLangs = null;
    this.initializing = null;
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
      const worker = await window.Tesseract.createWorker(langs, 1, {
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
      });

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
    const worker = await this.ensureWorker(langs, onProgress);
    const { data } = await worker.recognize(canvas);
    return data;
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
 * Try reading any visible GS1 QR / DataMatrix / Code128 via native BarcodeDetector
 * when supported by Chrome/Edge/Android (fails silently on unsupported browsers).
 */
export async function tryDetectGs1Barcode(canvas) {
  if (typeof window === "undefined" || !("BarcodeDetector" in window)) {
    return null;
  }
  try {
    const formats = ["qr_code", "data_matrix", "code_128"];
    const detector = new window.BarcodeDetector({ formats });
    const hits = await detector.detect(canvas);
    for (const hit of hits) {
      const val = String(hit.rawValue || "").trim();
      if (!val) continue;
      // Check GS1 pattern: ]d2 / ]Q3 prefix or 01+14digits or (01)...
      const cleaned = val.replace(/^\]\w\d/, "").replace(/\u001d/g, "|");
      if (cleaned.includes("(17)") || cleaned.includes("(10)") || /^01\d{14}/.test(cleaned)) {
        // Convert plain AI string 01<14>17<6>10<lot> if needed
        const plainMatch = cleaned.match(/^01(\d{14})(?:17(\d{6}))?(?:10([^|]+))?/);
        if (plainMatch) {
          const parsedFromPlain = parsePharmaceuticalOcr(
            `(01)${plainMatch[1]} ${plainMatch[2] ? `(17)${plainMatch[2]}` : ""} ${plainMatch[3] ? `(10)${plainMatch[3]}` : ""}`
          );
          if (parsedFromPlain.lot || parsedFromPlain.expiryYymmdd) {
            return { ...parsedFromPlain, layoutDetected: "BARCODE_DETECTOR" };
          }
        }
        const parsedHri = parsePharmaceuticalOcr(cleaned);
        if (parsedHri.lot || parsedHri.expiryYymmdd) {
          return { ...parsedHri, layoutDetected: "BARCODE_DETECTOR" };
        }
      }
    }
  } catch (e) {
    // Native BarcodeDetector unavailable or rejected; continue with OCR
  }
  return null;
}

/**
 * Multi-pass OCR pipeline:
 * 1) Try native BarcodeDetector if enabled
 * 2) Run OCR Pass 1 (mode='contrast' or user-chosen mode='invert')
 * 3) If lot OR expiry missing and mode wasn't already 'binary', auto-run Pass 2 ('binary')
 *    and merge the best non-empty fields.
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

  // Optional instant 2D barcode decode if user pointed camera at an existing GS1 barcode
  const barcodeHit = await tryDetectGs1Barcode(croppedCanvas);
  if (barcodeHit && barcodeHit.lot && barcodeHit.expiryYymmdd) {
    notify("Decoded GS1 barcode directly", 1);
    return {
      parsed: barcodeHit,
      processedCanvas: croppedCanvas,
      rawText: barcodeHit.rawText
    };
  }

  notify("Preprocessing image...", 0.1);
  const pass1Canvas = preprocessForOcr(croppedCanvas, preprocessMode);

  notify(`Running offline OCR (${langs})...`, 0.25);
  const data1 = await ocrEngine.recognizeCanvas(pass1Canvas, langs, (m) => {
    if (m.status === "recognizing text" && typeof m.progress === "number") {
      notify("Recognizing text (Pass 1)...", 0.25 + m.progress * 0.5);
    } else if (m.status) {
      notify(m.status, 0.2);
    }
  });

  let parsed1 = parsePharmaceuticalOcr(data1.text || "");
  let finalCanvas = pass1Canvas;
  let combinedRaw = data1.text || "";

  // Auto Pass 2 with Otsu binarization if missing Lot or Expiry
  if ((!parsed1.lot || !parsed1.expiryYymmdd) && preprocessMode === "contrast") {
    notify("Refining with high-contrast binarization (Pass 2)...", 0.78);
    const pass2Canvas = preprocessForOcr(croppedCanvas, "binary");
    const data2 = await ocrEngine.recognizeCanvas(pass2Canvas, langs);
    const parsed2 = parsePharmaceuticalOcr(data2.text || "");

    const merged = {
      ...parsed1,
      lot: parsed1.lot || parsed2.lot,
      expiryDisplay: parsed1.expiryDisplay || parsed2.expiryDisplay,
      expiryYymmdd: parsed1.expiryYymmdd || parsed2.expiryYymmdd,
      expiryIso: parsed1.expiryIso || parsed2.expiryIso,
      expirySource: parsed1.expirySource || parsed2.expirySource,
      endOfMonthApplied: parsed1.expiryYymmdd ? parsed1.endOfMonthApplied : parsed2.endOfMonthApplied,
      mfgIgnored: parsed1.mfgIgnored || parsed2.mfgIgnored,
      gtinFound: parsed1.gtinFound || parsed2.gtinFound,
      layoutDetected:
        parsed1.lot && parsed1.expiryYymmdd
          ? parsed1.layoutDetected
          : (parsed2.lot && parsed2.expiryYymmdd ? parsed2.layoutDetected : `${parsed1.layoutDetected}+BIN`),
      rawText: [parsed1.rawText, "--- PASS 2 (BINARY) ---", parsed2.rawText].filter(Boolean).join("\n")
    };

    if (merged.lot && merged.expiryYymmdd) {
      merged.confidence = "HIGH";
    } else if (merged.lot || merged.expiryYymmdd) {
      merged.confidence = "PARTIAL";
    }

    if ((!parsed1.lot && parsed2.lot) || (!parsed1.expiryYymmdd && parsed2.expiryYymmdd)) {
      finalCanvas = pass2Canvas;
    }
    parsed1 = merged;
    combinedRaw = merged.rawText;
  }

  notify("OCR Complete", 1);
  return {
    parsed: parsed1,
    processedCanvas: finalCanvas,
    rawText: combinedRaw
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
      throw new Error("Live camera API requires HTTPS or localhost. Use 'Take Photo / Upload Image' instead.");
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

  captureRoi(roiFraction = { x: 0.08, y: 0.25, w: 0.84, h: 0.5 }, rotationDeg = 0) {
    const vw = this.videoEl.videoWidth;
    const vh = this.videoEl.videoHeight;
    if (!vw || !vh) throw new Error("Camera video frame not ready yet.");

    const rect = {
      x: vw * roiFraction.x,
      y: vh * roiFraction.y,
      width: vw * roiFraction.w,
      height: vh * roiFraction.h
    };
    return cropAndRotateCanvas(this.videoEl, rect, rotationDeg);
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

export { cropAndRotateCanvas, loadImageFile };
