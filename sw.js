const CACHE_NAME = "rx-label-scanner-v6";

const CORE_ASSETS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./css/app.css",
  "./js/app.js",
  "./js/ocr-parser.js",
  "./js/image-preprocess.js",
  "./js/paddle-ocr-engine.js",
  "./js/camera-scanner.js",
  "./js/box-identifier.js",
  "./js/barcode-engine.js",
  "./js/xlsx-codec.js",
  "./vendor/paddleocr/paddle-ocr.bundle.js",
  "./vendor/paddleocr/ort/ort-wasm-simd-threaded.mjs",
  "./vendor/paddleocr/ort/ort-wasm-simd-threaded.wasm",
  "./vendor/paddleocr/ort/ort-wasm-simd-threaded.jsep.mjs",
  "./vendor/paddleocr/ort/ort-wasm-simd-threaded.jsep.wasm",
  "./vendor/paddleocr/models/PP-OCRv6_tiny_det.ort",
  "./vendor/paddleocr/models/PP-OCRv6_tiny_rec.ort",
  "./vendor/paddleocr/models/ppocrv6_tiny_dict.txt",
  "./vendor/tesseract/tesseract.min.js",
  "./vendor/tesseract/worker.min.js",
  "./vendor/tesseract/tesseract-core-lstm.js",
  "./vendor/tesseract/tesseract-core-lstm.wasm",
  "./vendor/tesseract/tesseract-core-lstm.wasm.js",
  "./vendor/tesseract/tesseract-core-simd-lstm.js",
  "./vendor/tesseract/tesseract-core-simd-lstm.wasm",
  "./vendor/tesseract/tesseract-core-simd-lstm.wasm.js",
  "./vendor/tesseract/lang/eng.traineddata.gz",
  "./vendor/tesseract/lang/chi_tra.traineddata.gz",
  "./vendor/tesseract/lang/chi_sim.traineddata.gz",
  "./vendor/bwip-js/bwip-js-min.js",
  "./vendor/zxing/zxing-reader.min.js",
  "./vendor/zxing/zxing_reader.wasm",
  "./icons/icon-192.png",
  "./icons/icon-512.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const reqUrl = new URL(event.request.url);
  if (reqUrl.origin !== self.location.origin) return;

  // Heavy static vendor/icon assets: Cache-First for instant offline speed
  if (reqUrl.pathname.includes("/vendor/") || reqUrl.pathname.includes("/icons/")) {
    event.respondWith(
      caches.match(event.request).then((cached) => {
        if (cached) return cached;
        return fetch(event.request).then((resp) => {
          if (resp && resp.ok) {
            const clone = resp.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return resp;
        });
      })
    );
    return;
  }

  // App shell (HTML/CSS/JS): Network-First with Cache Fallback so updates apply immediately when online
  event.respondWith(
    fetch(event.request)
      .then((resp) => {
        if (resp && resp.ok) {
          const clone = resp.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return resp;
      })
      .catch(() => caches.match(event.request))
  );
});
