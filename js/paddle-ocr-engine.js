/**
 * Offline PaddleOCR Engine Wrapper (ONNX Runtime Web + PP-OCRv6 Tiny)
 * Runs 100% locally in browser WASM from vendor/paddleocr/ (zero external network calls).
 */

function linesToWordsAndText(result) {
  const lines = Array.isArray(result?.lines) ? result.lines : [];
  const words = [];
  const rowTexts = [];

  for (const row of lines) {
    if (!Array.isArray(row)) continue;
    const rowStr = row
      .map((item) => (item?.text ? String(item.text).trim() : ""))
      .filter(Boolean)
      .join(" ");
    if (rowStr) rowTexts.push(rowStr);

    for (const item of row) {
      if (!item || !item.text) continue;
      const box = item.box || {};
      words.push({
        text: String(item.text),
        confidence: (Number(item.confidence) || 0) * 100,
        bbox: {
          x0: box.x || 0,
          y0: box.y || 0,
          x1: (box.x || 0) + (box.width || 0),
          y1: (box.y || 0) + (box.height || 0)
        }
      });
    }
  }

  return {
    text: result?.text || rowTexts.join("\n"),
    words,
    confidence: Number(result?.confidence) || 0
  };
}

class OfflinePaddleOcrEngine {
  constructor() {
    this.service = null;
    this.initializing = null;
    this.failedPermanent = false;
    this._mutex = Promise.resolve();
  }

  _enqueue(fn) {
    const run = this._mutex.then(fn, fn);
    this._mutex = run.catch(() => {});
    return run;
  }

  isAvailable() {
    return (
      !this.failedPermanent &&
      typeof window !== "undefined" &&
      Boolean(window.PaddleOcrOffline && window.PaddleOcrOffline.PaddleOcrService)
    );
  }

  async ensureReady(onStatus = null) {
    if (!this.isAvailable()) {
      throw new Error("Offline PaddleOCR bundle is not loaded.");
    }
    if (this.service) return this.service;
    if (this.initializing) return this.initializing;

    const doInit = async () => {
      const { ort, PaddleOcrService } = window.PaddleOcrOffline;
      const baseHref = new URL(".", window.location.href).href;

      if (ort?.env?.wasm) {
        ort.env.wasm.wasmPaths = new URL("vendor/paddleocr/ort/", baseHref).href;
        // Single-threaded WASM works reliably without Cross-Origin-Opener-Policy headers
        ort.env.wasm.numThreads = 1;
      }

      if (typeof onStatus === "function") {
        onStatus("Loading offline PaddleOCR neural model...", 0.15);
      }

      const service = new PaddleOcrService({
        model: {
          detection: new URL("vendor/paddleocr/models/PP-OCRv6_tiny_det.ort", baseHref).href,
          recognition: new URL("vendor/paddleocr/models/PP-OCRv6_tiny_rec.ort", baseHref).href,
          charactersDictionary: new URL("vendor/paddleocr/models/ppocrv6_tiny_dict.txt", baseHref).href
        },
        session: {
          executionProviders: ["wasm"],
          graphOptimizationLevel: "disabled"
        },
        processing: {
          engine: "canvas"
        }
      });

      await service.initialize();
      this.service = service;
      return service;
    };

    this.initializing = doInit().catch((err) => {
      console.warn("PaddleOCR init failed, will use Tesseract fallback:", err);
      this.failedPermanent = true;
      this.initializing = null;
      throw err;
    });

    try {
      return await this.initializing;
    } finally {
      this.initializing = null;
    }
  }

  async recognizeCanvas(canvas, onStatus = null) {
    return this._enqueue(async () => {
      const service = await this.ensureReady(onStatus);
      if (typeof onStatus === "function") {
        onStatus("Recognizing with PaddleOCR...", 0.55);
      }
      const raw = await service.recognize(canvas, { noCache: true });
      return linesToWordsAndText(raw);
    });
  }

  async destroy() {
    if (this.service) {
      await this.service.destroy();
      this.service = null;
    }
  }
}

export const paddleOcrEngine = new OfflinePaddleOcrEngine();
export { linesToWordsAndText };
