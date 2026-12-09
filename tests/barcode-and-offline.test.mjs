import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  computeMod10CheckDigit,
  isValidMod10,
  normalizeGtin14,
  classifyGtin,
  buildGs1Payloads,
  OfflineQR,
  generateZplLabel
} from "../js/barcode-engine.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

test("GS1 Modulo-10 Check Digit & GTIN Classification", () => {
  assert.equal(isValidMod10("4895160300680"), true);
  assert.equal(normalizeGtin14("4895160300680"), "04895160300680");
  assert.equal(classifyGtin("4895160300680").status, "GTIN_13");

  const body = "0200000000001";
  const chk = computeMod10CheckDigit(body);
  const full14 = body + chk;
  assert.equal(isValidMod10(full14), true);
  assert.equal(classifyGtin(full14).isPlaceholder, true);
  assert.equal(classifyGtin("1234567890123").status, "INVALID");
});

test("OfflineQR encodes valid ISO/IEC 18004 matrix with fixed format bits", () => {
  const { plain } = buildGs1Payloads("04895160300680", "280831", "A12345");
  assert.equal(plain, "01048951603006801728083110A12345");

  const { size, grid, version } = OfflineQR.encodeMatrix(plain);
  assert.ok(version >= 2 && version <= 10);
  assert.equal(grid.length, size);
  // Always-dark module at (size - 8, 8)
  assert.equal(grid[size - 8][8], 1);
  // Format copy A & copy B parity check: (8, 0) must equal (size - 1, 8), and (8, 8) must equal (8, size - 8)
  assert.equal(grid[8][0], grid[size - 1][8]);
  assert.equal(grid[8][8], grid[8][size - 8]);
  assert.equal(grid[0][8], grid[8][size - 1]);
});

test("Zebra ZPL II output fits 100mm x 80mm (800 x 640 dots @ 203 dpi)", () => {
  const zplQr = generateZplLabel(
    {
      itemCode: "DAPA01",
      box: "A",
      drugName: "DAPAGLIFLOZIN TABLET 10MG",
      brand: "FORXIGA",
      maxFilling: "8",
      packSize: "28",
      scanCode: "2D",
      binNo: "H1E3",
      bulkLoc: "T9C2",
      lot: "A12345",
      expiryDisplay: "31/08/2028",
      yymmdd: "280831",
      gtin14: "04895160300680",
      isShortExpiry: true
    },
    { widthMm: 100, heightMm: 80, barcodeFormat: "gs1_qr_plain", printTimestamp: "Print on 09-12-2026 21:00" }
  );

  assert.ok(zplQr.includes("^PW800"));
  assert.ok(zplQr.includes("^LL640"));
  assert.ok(zplQr.includes("^BQN,2,6^FDMA,01048951603006801728083110A12345^FS"));
  assert.ok(zplQr.includes("SHORT EXP"));

  const zplDm = generateZplLabel(
    {
      itemCode: "DAPA01",
      box: "A",
      drugName: "DAPAGLIFLOZIN TABLET 10MG",
      lot: "A12345",
      expiryDisplay: "31/08/2028",
      yymmdd: "280831",
      gtin14: "04895160300680"
    },
    { widthMm: 100, heightMm: 80, barcodeFormat: "gs1_datamatrix" }
  );
  assert.ok(zplDm.includes("^BXN,7,200,,,,_1^FD_101048951603006801728083110A12345^FS"));
});

test("100% Offline Audit: zero external http/https CDN URLs in app source & sw.js assets exist", () => {
  const filesToAudit = [
    "index.html",
    "manifest.webmanifest",
    "sw.js",
    "css/app.css",
    "js/app.js",
    "js/barcode-engine.js",
    "js/camera-scanner.js",
    "js/image-preprocess.js",
    "js/ocr-parser.js",
    "js/xlsx-codec.js"
  ];

  for (const rel of filesToAudit) {
    const content = fs.readFileSync(path.join(ROOT, rel), "utf8");
    // Strip OpenXML namespace/relationship schema URIs in xlsx-codec.js before checking for external URLs
    const withoutXmlns = content.replace(/(?:xmlns(?::r)?|Type)="http:\/\/schemas\.[^"]+"/g, "");
    const matches = withoutXmlns.match(/https?:\/\/[^\s"'`)]+/g) || [];
    assert.equal(matches.length, 0, `Unexpected external URL in ${rel}: ${matches.join(", ")}`);
  }

  // Verify every precached asset in sw.js exists on disk
  const swText = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
  const assetMatches = [...swText.matchAll(/"(\.\/[^"]+)"/g)].map((m) => m[1]);
  assert.ok(assetMatches.length >= 20);
  for (const asset of assetMatches) {
    if (asset === "./") continue;
    const diskPath = path.join(ROOT, asset.slice(2));
    assert.equal(fs.existsSync(diskPath), true, `Missing precached asset: ${asset}`);
  }
});
