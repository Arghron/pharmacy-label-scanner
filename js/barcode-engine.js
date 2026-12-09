/**
 * Offline 2D Barcode Engine + GS1 Modulo-10 Utilities + Zebra ZPL Generator
 * Supports:
 *  - GS1 QR (Standard): 01{GTIN14}17{YYMMDD}10{LOT} via fixed ISO/IEC 18004 OfflineQR
 *  - GS1 QR (FNC1):     (01){GTIN14}(17){YYMMDD}(10){LOT} via local bwip-js
 *  - GS1 DataMatrix:    (01){GTIN14}(17){YYMMDD}(10){LOT} via local bwip-js ECC200
 *  - Zebra ZPL II (203 dpi, default 100mm x 80mm = 800 x 640 dots)
 */

export function computeMod10CheckDigit(bodyDigits) {
  let sum = 0;
  let weight = 3;
  for (let i = bodyDigits.length - 1; i >= 0; i--) {
    sum += parseInt(bodyDigits[i], 10) * weight;
    weight = weight === 3 ? 1 : 3;
  }
  const mod = sum % 10;
  return mod === 0 ? "0" : String(10 - mod);
}

export function isValidMod10(fullDigits) {
  if (!/^\d{12,14}$/.test(fullDigits)) return false;
  const body = fullDigits.slice(0, -1);
  const check = fullDigits.slice(-1);
  return computeMod10CheckDigit(body) === check;
}

export function normalizeGtin14(raw) {
  const d = String(raw || "").replace(/\D/g, "");
  if (d.length === 12) return "00" + d;
  if (d.length === 13) return "0" + d;
  if (d.length === 14) return d;
  return "";
}

export function classifyGtin(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (!digits) {
    return {
      status: "EMPTY",
      label: "No GTIN",
      badgeClass: "badge-gray",
      isPlaceholder: false,
      isValid: false,
      gtin14: ""
    };
  }

  if (digits.length < 12 || digits.length > 14 || !isValidMod10(digits)) {
    return {
      status: "INVALID",
      label: "Invalid Check Digit",
      badgeClass: "badge-red",
      isPlaceholder: false,
      isValid: false,
      gtin14: ""
    };
  }

  const gtin14 = normalizeGtin14(digits);

  if (digits.length === 12) {
    return {
      status: "UPC_A",
      label: "1D UPC-A (12-digit)",
      badgeClass: "badge-blue",
      isPlaceholder: false,
      isValid: true,
      gtin14
    };
  }

  const isInternal200 =
    (digits.length === 13 && /^2\d{2}/.test(digits)) ||
    (digits.length === 14 && /^02\d{2}/.test(digits));

  if (isInternal200) {
    return {
      status: "PLACEHOLDER",
      label: "Internal Placeholder GTIN",
      badgeClass: "badge-purple",
      isPlaceholder: true,
      isValid: true,
      gtin14
    };
  }

  if (digits.length === 13) {
    return {
      status: "GTIN_13",
      label: "Commercial GTIN-13",
      badgeClass: "badge-green",
      isPlaceholder: false,
      isValid: true,
      gtin14
    };
  }

  return {
    status: "GTIN_14",
    label: "Commercial GTIN-14",
    badgeClass: "badge-green",
    isPlaceholder: false,
    isValid: true,
    gtin14
  };
}

export function buildGs1Payloads(gtin14, yymmdd, lot) {
  const cleanLot = String(lot || "").trim().toUpperCase().replace(/\s+/g, "").slice(0, 20);
  return {
    plain: `01${gtin14}17${yymmdd}10${cleanLot}`,
    hri: `(01)${gtin14}(17)${yymmdd}(10)${cleanLot}`,
    cleanLot
  };
}

/* ==========================================================================
   FIXED ISO/IEC 18004 OFFLINE QR CODE ENCODER (Versions 1..10, Level M)
   ========================================================================== */
export const OfflineQR = (function () {
  const EXP = new Uint8Array(512);
  const LOG = new Uint8Array(256);
  (function initGF() {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) {
      EXP[i] = EXP[i - 255];
    }
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return EXP[LOG[a] + LOG[b]];
  }

  function rsGeneratorPoly(ecLen) {
    let poly = new Uint8Array([1]);
    for (let i = 0; i < ecLen; i++) {
      const next = new Uint8Array(poly.length + 1);
      const factor = EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsComputeEC(dataBytes, ecLen) {
    const gen = rsGeneratorPoly(ecLen);
    const rem = new Uint8Array(ecLen);
    for (let i = 0; i < dataBytes.length; i++) {
      const factor = dataBytes[i] ^ rem[0];
      for (let j = 0; j < ecLen - 1; j++) {
        rem[j] = rem[j + 1] ^ gfMul(gen[j + 1], factor);
      }
      rem[ecLen - 1] = gfMul(gen[ecLen], factor);
    }
    return rem;
  }

  const RS_BLOCKS_M = {
    1: [[1, 16, 10]],
    2: [[1, 28, 16]],
    3: [[1, 44, 26]],
    4: [[2, 32, 18]],
    5: [[2, 43, 24]],
    6: [[4, 27, 16]],
    7: [[4, 31, 18]],
    8: [[2, 38, 22], [2, 39, 22]],
    9: [[3, 36, 22], [2, 37, 22]],
    10: [[4, 43, 26], [1, 44, 26]]
  };

  const ALIGNMENT_CENTERS = {
    1: [],
    2: [6, 18],
    3: [6, 22],
    4: [6, 26],
    5: [6, 30],
    6: [6, 34],
    7: [6, 22, 38],
    8: [6, 24, 42],
    9: [6, 26, 46],
    10: [6, 28, 50]
  };

  const VERSION_INFO_BITS = {
    7: 0x07c94,
    8: 0x085bc,
    9: 0x09a99,
    10: 0x0a4d3
  };

  // Level M (00) + Masks 0..7 XORed with 0x5412
  const FORMAT_INFO_M = [
    0x5412, 0x5125, 0x5e7c, 0x5b4b,
    0x45f9, 0x40ce, 0x4f97, 0x4aa0
  ];

  function getTotalDataCodewords(ver) {
    return RS_BLOCKS_M[ver].reduce((sum, grp) => sum + grp[0] * grp[1], 0);
  }

  function encodeByteStream(bytes) {
    let chosenVer = -1;
    for (let v = 1; v <= 10; v++) {
      const cap = getTotalDataCodewords(v);
      const headerBits = 4 + (v >= 10 ? 16 : 8);
      const neededBytes = Math.ceil((headerBits + bytes.length * 8) / 8);
      if (neededBytes <= cap) {
        chosenVer = v;
        break;
      }
    }
    if (chosenVer === -1) {
      throw new Error("Input string exceeds Version 10-M capacity");
    }

    const cap = getTotalDataCodewords(chosenVer);
    const bits = [];
    function pushBits(val, len) {
      for (let i = len - 1; i >= 0; i--) {
        bits.push((val >>> i) & 1);
      }
    }

    pushBits(0b0100, 4);
    pushBits(bytes.length, chosenVer >= 10 ? 16 : 8);
    for (let i = 0; i < bytes.length; i++) {
      pushBits(bytes[i], 8);
    }

    const maxBits = cap * 8;
    const termLen = Math.min(4, maxBits - bits.length);
    pushBits(0, termLen);

    while (bits.length % 8 !== 0) {
      bits.push(0);
    }

    const dataCodewords = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      dataCodewords.push(b);
    }

    const padBytes = [0xec, 0x11];
    let padIdx = 0;
    while (dataCodewords.length < cap) {
      dataCodewords.push(padBytes[padIdx % 2]);
      padIdx++;
    }

    const blockSpecs = RS_BLOCKS_M[chosenVer];
    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;

    for (const [count, dataLen, ecLen] of blockSpecs) {
      for (let b = 0; b < count; b++) {
        const slice = new Uint8Array(dataCodewords.slice(offset, offset + dataLen));
        offset += dataLen;
        dataBlocks.push(slice);
        ecBlocks.push(rsComputeEC(slice, ecLen));
      }
    }

    const interleaved = [];
    const maxDataLen = Math.max(...dataBlocks.map(b => b.length));
    for (let i = 0; i < maxDataLen; i++) {
      for (let b = 0; b < dataBlocks.length; b++) {
        if (i < dataBlocks[b].length) interleaved.push(dataBlocks[b][i]);
      }
    }

    const maxEcLen = Math.max(...ecBlocks.map(b => b.length));
    for (let i = 0; i < maxEcLen; i++) {
      for (let b = 0; b < ecBlocks.length; b++) {
        if (i < ecBlocks[b].length) interleaved.push(ecBlocks[b][i]);
      }
    }

    return { version: chosenVer, codewords: interleaved };
  }

  function shouldInvert(mask, r, c) {
    switch (mask) {
      case 0: return (r + c) % 2 === 0;
      case 1: return r % 2 === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      case 5: return ((r * c) % 2 + (r * c) % 3) === 0;
      case 6: return (((r * c) % 2 + (r * c) % 3) % 2) === 0;
      case 7: return (((r + c) % 2 + (r * c) % 3) % 2) === 0;
      default: return false;
    }
  }

  // Exact ISO/IEC 18004 Section 7.9.1 format bit placement (15 bits, MSB=14 -> LSB=0)
  function applyFormatBits(grid, size, fmt) {
    const copyA = [
      [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
      [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]
    ];
    const copyB = [
      [size - 1, 8], [size - 2, 8], [size - 3, 8], [size - 4, 8],
      [size - 5, 8], [size - 6, 8], [size - 7, 8],
      [8, size - 8], [8, size - 7], [8, size - 6], [8, size - 5],
      [8, size - 4], [8, size - 3], [8, size - 2], [8, size - 1]
    ];

    for (let i = 0; i < 15; i++) {
      const bit = (fmt >>> (14 - i)) & 1;
      const [r1, c1] = copyA[i];
      const [r2, c2] = copyB[i];
      grid[r1][c1] = bit;
      grid[r2][c2] = bit;
    }
  }

  function computePenalty(grid, size) {
    let penalty = 0;
    for (let r = 0; r < size; r++) {
      let runColor = grid[r][0];
      let runLen = 1;
      for (let c = 1; c < size; c++) {
        if (grid[r][c] === runColor) {
          runLen++;
        } else {
          if (runLen >= 5) penalty += 3 + (runLen - 5);
          runColor = grid[r][c];
          runLen = 1;
        }
      }
      if (runLen >= 5) penalty += 3 + (runLen - 5);
    }
    for (let c = 0; c < size; c++) {
      let runColor = grid[0][c];
      let runLen = 1;
      for (let r = 1; r < size; r++) {
        if (grid[r][c] === runColor) {
          runLen++;
        } else {
          if (runLen >= 5) penalty += 3 + (runLen - 5);
          runColor = grid[r][c];
          runLen = 1;
        }
      }
      if (runLen >= 5) penalty += 3 + (runLen - 5);
    }
    for (let r = 0; r < size - 1; r++) {
      for (let c = 0; c < size - 1; c++) {
        const v = grid[r][c];
        if (v === grid[r][c + 1] && v === grid[r + 1][c] && v === grid[r + 1][c + 1]) {
          penalty += 3;
        }
      }
    }
    let dark = 0;
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) dark += grid[r][c];
    }
    const pct = (dark * 100) / (size * size);
    penalty += Math.floor(Math.abs(pct - 50) / 5) * 10;
    return penalty;
  }

  function buildMatrix(version, codewords) {
    const size = version * 4 + 17;
    const modules = Array.from({ length: size }, () => new Uint8Array(size));
    const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

    function setFunc(r, c, val) {
      if (r >= 0 && r < size && c >= 0 && c < size) {
        modules[r][c] = val ? 1 : 0;
        isFunc[r][c] = 1;
      }
    }

    function placeFinder(topR, leftC) {
      for (let dr = -1; dr <= 7; dr++) {
        for (let dc = -1; dc <= 7; dc++) {
          const r = topR + dr;
          const c = leftC + dc;
          if (r < 0 || r >= size || c < 0 || c >= size) continue;
          const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
          const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
          const inInner = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
          setFunc(r, c, inOuter && (onBorder || inInner) ? 1 : 0);
        }
      }
    }

    placeFinder(0, 0);
    placeFinder(0, size - 7);
    placeFinder(size - 7, 0);

    const centers = ALIGNMENT_CENTERS[version];
    for (let i = 0; i < centers.length; i++) {
      for (let j = 0; j < centers.length; j++) {
        const cr = centers[i];
        const cc = centers[j];
        if ((cr <= 8 && cc <= 8) || (cr <= 8 && cc >= size - 9) || (cr >= size - 9 && cc <= 8)) {
          continue;
        }
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const isDark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
            setFunc(cr + dr, cc + dc, isDark ? 1 : 0);
          }
        }
      }
    }

    for (let i = 8; i < size - 8; i++) {
      const bit = i % 2 === 0 ? 1 : 0;
      if (!isFunc[6][i]) setFunc(6, i, bit);
      if (!isFunc[i][6]) setFunc(i, 6, bit);
    }

    // Dark module & reserve format info areas
    setFunc(size - 8, 8, 1);
    for (let i = 0; i < 9; i++) {
      if (i !== 6) {
        if (!isFunc[8][i]) setFunc(8, i, 0);
        if (!isFunc[i][8]) setFunc(i, 8, 0);
      }
    }
    for (let i = 0; i < 8; i++) {
      if (!isFunc[8][size - 1 - i]) setFunc(8, size - 1 - i, 0);
    }
    for (let i = 0; i < 7; i++) {
      if (!isFunc[size - 1 - i][8]) setFunc(size - 1 - i, 8, 0);
    }

    if (version >= 7) {
      const vBits = VERSION_INFO_BITS[version];
      for (let i = 0; i < 18; i++) {
        const bit = (vBits >>> i) & 1;
        const a = Math.floor(i / 3);
        const b = (i % 3) + size - 11;
        setFunc(a, b, bit);
        setFunc(b, a, bit);
      }
    }

    const bitStream = [];
    for (let i = 0; i < codewords.length; i++) {
      for (let b = 7; b >= 0; b--) {
        bitStream.push((codewords[i] >>> b) & 1);
      }
    }

    let bitIdx = 0;
    let upward = true;
    for (let rightCol = size - 1; rightCol >= 1; rightCol -= 2) {
      if (rightCol === 6) rightCol = 5;
      for (let step = 0; step < size; step++) {
        const r = upward ? size - 1 - step : step;
        for (let dx = 0; dx < 2; dx++) {
          const c = rightCol - dx;
          if (!isFunc[r][c]) {
            modules[r][c] = bitIdx < bitStream.length ? bitStream[bitIdx++] : 0;
          }
        }
      }
      upward = !upward;
    }

    let bestMask = 0;
    let bestPenalty = Infinity;
    let bestGrid = null;

    for (let mask = 0; mask < 8; mask++) {
      const candidate = Array.from({ length: size }, (_, r) => {
        const row = new Uint8Array(size);
        for (let c = 0; c < size; c++) {
          let val = modules[r][c];
          if (!isFunc[r][c] && shouldInvert(mask, r, c)) {
            val ^= 1;
          }
          row[c] = val;
        }
        return row;
      });

      applyFormatBits(candidate, size, FORMAT_INFO_M[mask]);
      const pen = computePenalty(candidate, size);
      if (pen < bestPenalty) {
        bestPenalty = pen;
        bestMask = mask;
        bestGrid = candidate;
      }
    }

    return { size, grid: bestGrid, version, mask: bestMask };
  }

  function encodeMatrix(text) {
    const encoder = new TextEncoder();
    const bytes = encoder.encode(text);
    const { version, codewords } = encodeByteStream(bytes);
    return buildMatrix(version, codewords);
  }

  function renderToCanvas(canvas, text) {
    const { size, grid } = encodeMatrix(text);
    const quiet = 2;
    const totalMods = size + quiet * 2;
    const scale = Math.max(4, Math.floor(192 / totalMods));
    const pxSize = totalMods * scale;

    canvas.width = pxSize;
    canvas.height = pxSize;

    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, pxSize, pxSize);
    ctx.fillStyle = "#000000";

    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (grid[r][c] === 1) {
          ctx.fillRect((c + quiet) * scale, (r + quiet) * scale, scale, scale);
        }
      }
    }
  }

  return { encodeMatrix, renderToCanvas };
})();

/**
 * Render a 2D GS1 barcode onto an HTMLCanvasElement.
 * format: 'gs1_qr_plain' | 'gs1_qr_fnc1' | 'gs1_datamatrix'
 */
export function renderGs1BarcodeToCanvas(canvas, { gtin14, yymmdd, lot, format = "gs1_qr_plain" }) {
  const { plain, hri } = buildGs1Payloads(gtin14, yymmdd, lot);
  const hasBwip = typeof window !== "undefined" && window.bwipjs && typeof window.bwipjs.toCanvas === "function";

  if (format === "gs1_datamatrix" && hasBwip) {
    window.bwipjs.toCanvas(canvas, {
      bcid: "gs1datamatrix",
      text: hri,
      scale: 5,
      padding: 2,
      backgroundcolor: "ffffff",
      barcolor: "000000"
    });
    return hri;
  }

  if (format === "gs1_qr_fnc1" && hasBwip) {
    window.bwipjs.toCanvas(canvas, {
      bcid: "gs1qrcode",
      text: hri,
      scale: 4,
      eclevel: "M",
      padding: 2,
      backgroundcolor: "ffffff",
      barcolor: "000000"
    });
    return hri;
  }

  // Default: GS1 QR Standard (01{GTIN14}17{YYMMDD}10{LOT})
  OfflineQR.renderToCanvas(canvas, plain);
  return plain;
}

/**
 * Generate Zebra ZPL II commands for 203 dpi thermal printers (Zebra GX420d / GX420t).
 * Default size: 76.2 mm x 50.8 mm (3" x 2") => 610 x 406 dots (8 dots/mm).
 */
export function generateZplLabel(label, options = {}) {
  const {
    widthMm = 76.2,
    heightMm = 50.8,
    barcodeFormat = "gs1_qr_plain",
    printTimestamp = "",
    showChecker = true
  } = options;

  const dpmm = 8; // 203 dpi = 8 dots/mm
  const pw = Math.round(widthMm * dpmm);
  const ll = Math.round(heightMm * dpmm);

  const safeText = (s) => String(s || "").replace(/[\^~\\]/g, " ").trim();
  const itemCode = safeText(label.itemCode || "-");
  const boxVal = safeText(label.box || "-");
  const drugName = safeText(label.drugName || "");
  const brand = safeText(label.brand || "");
  const maxFill = safeText(label.maxFilling || "-");
  const packSize = safeText(label.packSize || "-");
  const scanCode = safeText(label.scanCode || "-");
  const binNo = safeText(label.binNo || "-");
  const bulkLoc = safeText(label.bulkLoc || "-");
  const lotClean = safeText(label.lot || "-");
  const expDisplay = safeText(label.expiryDisplay || "-");
  const isShort = Boolean(label.isShortExpiry);

  // Compact 3" x 2" (76.2 x 50.8 mm = 610 x 406 dots) High-Legibility GX420t Layout
  if (widthMm <= 85 || heightMm <= 60) {
    const lines = [
      "^XA",
      `^PW${pw}`,
      `^LL${ll}`,
      "^LH0,0",
      "^CI28",
      // Outer border
      `^FO10,10^GB${pw - 20},${ll - 20},3^FS`,
      // Top strip (y=18..60): Item Code | Bin/Buf | Box A/B
      `^FO20,22^GB144,38,2^FS`,
      `^FO24,28^A0N,30,30^FB136,1,0,C^FD${itemCode}^FS`,
      `^FO172,26^A0N,22,22^FD${binNo} / ${bulkLoc}^FS`,
      `^FO${pw - 114},22^GB94,38,3^FS`,
      `^FO${pw - 110},28^A0N,30,30^FB86,1,0,C^FDBOX ${boxVal}^FS`,
      // Drug Name band (y=66..162)
      `^FO20,66^GB${pw - 40},96,2^FS`,
      `^FO28,74^A0N,28,28^FB${pw - 56},3,3,C^FD${drugName}${brand ? ` [${brand}]` : ""}^FS`
    ];

    // Main split (y=168..356): Left info (x=20..388) + Right 2D barcode (x=396..590)
    const leftW = Math.min(368, Math.round(pw * 0.6));
    const qrX = 20 + leftW + 8;
    const qrW = pw - 20 - qrX;

    lines.push(
      `^FO20,168^GB${leftW},188,2^FS`,
      `^FO20,232^GB${leftW},1,1^FS`,
      `^FO20,306^GB${leftW},1,1^FS`,
      `^FO30,188^A0N,22,22^FDLOT:^FS`,
      `^FO96,182^A0N,32,32^FD${lotClean}^FS`,
      `^FO30,254^A0N,22,22^FDEXP:^FS`,
      `^FO96,248^A0N,32,32^FD${expDisplay}^FS`
    );

    if (isShort) {
      lines.push(
        `^FO282,250^GB96,30,2^FS`,
        `^FO286,256^A0N,20,20^FB88,1,0,C^FDSHORT^FS`
      );
    }

    lines.push(
      `^FO30,320^A0N,22,22^FDMax:${maxFill}  Pk:${packSize}  ${scanCode}^FS`,
      `^FO${qrX},168^GB${qrW},188,2^FS`
    );

    if (label.gtin14 && label.yymmdd && label.lot) {
      const { plain, hri } = buildGs1Payloads(label.gtin14, label.yymmdd, label.lot);
      const bcX = qrX + Math.max(12, Math.round((qrW - 150) / 2));
      if (barcodeFormat === "gs1_datamatrix") {
        const zplDm = `_101${label.gtin14}17${label.yymmdd}10${lotClean}`;
        lines.push(`^FO${bcX + 10},184^BXN,6,200,,,,_1^FD${zplDm}^FS`);
      } else {
        const qrData = barcodeFormat === "gs1_qr_fnc1" ? hri : plain;
        lines.push(`^FO${bcX},174^BQN,2,5^FDMA,${qrData}^FS`);
      }
    } else {
      lines.push(`^FO${qrX + 8},246^A0N,20,20^FB${qrW - 16},2,2,C^FDNO 2D^FS`);
    }

    // Footer (y=364)
    lines.push(`^FO20,${ll - 40}^A0N,18,18^FD${safeText(printTimestamp)}^FS`);
    if (showChecker) {
      lines.push(`^FO${Math.round(pw * 0.48)},${ll - 40}^A0N,18,18^FD1st:______  2nd:______^FS`);
    }
    lines.push("^XZ");
    return lines.join("\n");
  }

  // Standard 100 x 80 mm (or larger) ZPL Layout
  const lines = [
    "^XA",
    `^PW${pw}`,
    `^LL${ll}`,
    "^LH0,0",
    "^CI28",
    // Outer Frame
    `^FO16,16^GB${pw - 32},${ll - 32},3^FS`,
    // Header Row: Item Code & Box
    `^FO28,28^A0N,26,26^FDItem Code:^FS`,
    `^FO165,24^GB175,38,2^FS`,
    `^FO173,31^A0N,28,28^FB159,1,0,C^FD${itemCode}^FS`,
    `^FO${pw - 185},28^A0N,26,26^FDBOX:^FS`,
    `^FO${pw - 108},24^GB76,38,3^FS`,
    `^FO${pw - 104},30^A0N,30,30^FB68,1,0,C^FD${boxVal}^FS`,
    // Middle Drug Name Box
    `^FO28,72^GB${pw - 56},132,2^FS`,
    `^FO38,84^A0N,30,30^FB${pw - 76},3,4,C^FD${drugName}^FS`
  ];

  if (brand) {
    lines.push(`^FO38,176^A0N,20,20^FB${pw - 76},1,0,C^FD[${brand}]^FS`);
  }

  // Bottom Left Structured Info Table (x=28, y=214, w=456, h=330)
  const tblW = Math.min(456, Math.round(pw * 0.57));
  const qrBoxX = 28 + tblW + 12;
  const qrBoxW = pw - 28 - qrBoxX;

  lines.push(`^FO28,214^GB${tblW},330,2^FS`);
  // Horizontal dividers in info table
  for (const rowY of [270, 326, 392, 468]) {
    lines.push(`^FO28,${rowY}^GB${tblW},1,1^FS`);
  }
  lines.push(
    `^FO38,230^A0N,22,22^FDMax/fill: ${maxFill}   Pack: ${packSize}   Scan: ${scanCode}^FS`,
    `^FO38,286^A0N,22,22^FDBin: ${binNo}   Buffer: ${bulkLoc}^FS`,
    `^FO38,340^A0N,22,22^FDLot/Batch:^FS`,
    `^FO170,336^A0N,30,30^FD${lotClean}^FS`,
    `^FO38,412^A0N,22,22^FDExpiry:^FS`,
    `^FO170,406^A0N,32,32^FD${expDisplay}^FS`
  );

  if (isShort) {
    lines.push(
      `^FO356,404^GB118,32,2^FS`,
      `^FO360,410^A0N,20,20^FB110,1,0,C^FDSHORT EXP^FS`
    );
  }

  if (label.gtin14 && label.yymmdd && label.lot) {
    const { plain, hri } = buildGs1Payloads(label.gtin14, label.yymmdd, label.lot);
    lines.push(`^FO38,490^A0N,20,20^FD(01) ${label.gtin14}^FS`);
    lines.push(`^FO38,516^A0N,18,18^FD(17) ${label.yymmdd}  (10) ${lotClean}^FS`);

    // Right 2D Barcode Box
    lines.push(`^FO${qrBoxX},214^GB${qrBoxW},330,2^FS`);
    const bcX = qrBoxX + Math.max(20, Math.round((qrBoxW - 190) / 2));
    if (barcodeFormat === "gs1_datamatrix") {
      // Zebra DataMatrix ECC200 (^BX) with GS1 FNC1 (_1)
      const zplDm = `_101${label.gtin14}17${label.yymmdd}10${lotClean}`;
      lines.push(`^FO${bcX + 12},232^BXN,7,200,,,,_1^FD${zplDm}^FS`);
    } else {
      // Zebra QR Code (^BQ)
      const qrData = barcodeFormat === "gs1_qr_fnc1" ? hri : plain;
      lines.push(`^FO${bcX},224^BQN,2,6^FDMA,${qrData}^FS`);
    }
    lines.push(`^FO${qrBoxX + 8},452^A0N,18,18^FB${qrBoxW - 16},1,0,C^FD2D GS1 SCAN^FS`);
    lines.push(`^FO${qrBoxX + 8},480^A0N,16,16^FB${qrBoxW - 16},2,2,C^FDEXP ${expDisplay}^FS`);
  } else {
    lines.push(`^FO38,492^A0N,20,20^FDGTIN / Lot / Expiry incomplete^FS`);
    lines.push(`^FO${qrBoxX},214^GB${qrBoxW},330,2^FS`);
    lines.push(`^FO${qrBoxX + 10},350^A0N,20,20^FB${qrBoxW - 20},2,4,C^FDNO 2D BARCODE^FS`);
  }

  // Footer Row: Print timestamp & optional 1st / 2nd Checker
  lines.push(`^FO28,${ll - 58}^A0N,18,18^FD${safeText(printTimestamp)}^FS`);
  if (showChecker) {
    lines.push(
      `^FO${Math.round(pw * 0.44)},${ll - 58}^A0N,20,20^FD1st:____________^FS`,
      `^FO${Math.round(pw * 0.72)},${ll - 58}^A0N,20,20^FD2nd:____________^FS`
    );
  }
  lines.push("^XZ");

  return lines.join("\n");
}
