import {
  computeMod10CheckDigit,
  normalizeGtin14,
  classifyGtin,
  buildGs1Payloads,
  renderGs1BarcodeToCanvas,
  generateZplLabel
} from "./barcode-engine.js";
import { ExcelXlsxCodec } from "./xlsx-codec.js";
import { parsePharmaceuticalOcr } from "./ocr-parser.js";
import {
  CameraController,
  cropAndRotateCanvas,
  loadImageFile,
  runSmartPharmaOcr,
  ocrEngine,
  scanBarcodesFast,
  computeFrameMotionState,
  runFastLiveOcrTick
} from "./camera-scanner.js";
import { paddleOcrEngine } from "./paddle-ocr-engine.js";
import {
  MAX_REF_IMAGES_PER_ITEM,
  RefImageStore,
  extractCanvasDescriptorPair,
  matchVisualDescriptorAgainstIndex,
  matchDrugByGtin,
  matchDrugFromOcrText
} from "./box-identifier.js";

/* ==========================================================================
   1. CONSTANTS & STORAGE KEYS
   ========================================================================== */
const STORAGE_KEY = "pharmacy_minibox_buffer_db_v7";
const LEGACY_KEYS = [
  "pharmacy_minibox_buffer_db_v6",
  "pharmacy_buffer_db_v5",
  "pharmacy_buffer_db_v4",
  "pharmacy_buffer_db_v3"
];
const SHOW_NON_MINIBOX_KEY = "pharmacy_show_non_minibox_v2";
const GS1_FIELDS_ENABLED_KEY = "pharmacy_gs1_fields_enabled_v2";
const CHECKER_FIELDS_ENABLED_KEY = "pharmacy_checker_fields_enabled_v1";
const LABEL_PREFS_KEY = "pharmacy_label_prefs_v2";
const DB_PASSWORD = "1234";

const DEFAULT_DATABASE = [
  { box: "A", binNo: "H2E2", bulkLoc: "X", itemCode: "AKYN01", drugName: "AKYNZEO (OR EQUIV) CAPSULE 300MG/0.5MG", packSize: "1", brand: "AKYNZEO", scanCode: "2D", maxFilling: "10", manualPickStation: "", widthMm: "", lengthMm: "", heightMm: "", miniboxItem: "Yes", gtin13: "" },
  { box: "A", binNo: "B3A2", bulkLoc: "X", itemCode: "BUDE15", drugName: "BUDESONIDE 160MCG + FORMOTEROL 4.5MCG 60DOSE(S)", packSize: "1", brand: "SYMBICORT", scanCode: "1D", maxFilling: "5", manualPickStation: "", widthMm: "", lengthMm: "", heightMm: "", miniboxItem: "Yes", gtin13: "" },
  { box: "A", binNo: "A2G1", bulkLoc: "X", itemCode: "CLOT04", drugName: "CLOTRIMAZOLE CREAM 1% 20G", packSize: "1", brand: "CANESTEN", scanCode: "2D", maxFilling: "10", manualPickStation: "", widthMm: "", lengthMm: "", heightMm: "", miniboxItem: "Yes", gtin13: "" },
  { box: "A", binNo: "H3G1", bulkLoc: "X", itemCode: "DAFL02", drugName: "DAFLON 500 (OR EQUIV) TABLET", packSize: "30", brand: "", scanCode: "2D", maxFilling: "13", manualPickStation: "", widthMm: "", lengthMm: "", heightMm: "", miniboxItem: "Yes", gtin13: "" },
  { box: "A", binNo: "H1E3", bulkLoc: "T9C2", itemCode: "DAPA01", drugName: "DAPAGLIFLOZIN (PROPANEDIOL) TABLET 10MG", packSize: "28", brand: "FORXIGA", scanCode: "2D", maxFilling: "8", manualPickStation: "", widthMm: "", lengthMm: "", heightMm: "", miniboxItem: "Yes", gtin13: "4895160300680" },
  { box: "A", binNo: "H3A1", bulkLoc: "X", itemCode: "DEXP01", drugName: "DEXPANTHENOL EYE GEL 50MG/G 10G", packSize: "1", brand: "CORNEREGEL", scanCode: "1D", maxFilling: "12", manualPickStation: "", widthMm: "", lengthMm: "", heightMm: "", miniboxItem: "Yes", gtin13: "" },
  { box: "A", binNo: "H1C3", bulkLoc: "X", itemCode: "ESCI01", drugName: "ESCITALOPRAM (OXALATE) TABLET 10MG", packSize: "28", brand: "LEXAPRO", scanCode: "2D", maxFilling: "11", manualPickStation: "", widthMm: "", lengthMm: "", heightMm: "", miniboxItem: "Yes", gtin13: "" },
  { box: "A", binNo: "H2C1", bulkLoc: "P1A3", itemCode: "ESOM02", drugName: "ESOMEPRAZOLE (MAGNESIUM) TABLET 40MG", packSize: "14", brand: "NEXIUM", scanCode: "1D", maxFilling: "13", manualPickStation: "", widthMm: "", lengthMm: "", heightMm: "", miniboxItem: "Yes", gtin13: "" },
  { box: "A", binNo: "H1E2", bulkLoc: "T13", itemCode: "FERR30", drugName: "FERRUM HAUSMANN (OR EQUIV) CHEW TAB 100MG FE", packSize: "30", brand: "", scanCode: "1D", maxFilling: "13", manualPickStation: "", widthMm: "", lengthMm: "", heightMm: "", miniboxItem: "Yes", gtin13: "" },
  { box: "A", binNo: "C6G2", bulkLoc: "P7B1", itemCode: "FLUT21", drugName: "FLUTICASONE FUROATE NAS SPRAY 27.5MCG/SPRAY 120SPRAY(S)", packSize: "1", brand: "AVAMYS", scanCode: "2D", maxFilling: "7", manualPickStation: "", widthMm: "", lengthMm: "", heightMm: "", miniboxItem: "Yes", gtin13: "" },
  { box: "A", binNo: "H1G1", bulkLoc: "X", itemCode: "METO16", drugName: "METOPROLOL CR TABLET 25MG", packSize: "14", brand: "BETALOC ZOK", scanCode: "1D", maxFilling: "12", manualPickStation: "", widthMm: "", lengthMm: "", heightMm: "", miniboxItem: "Yes", gtin13: "" },
  { box: "A", binNo: "F3A1", bulkLoc: "X", itemCode: "MUPI02", drugName: "MUPIROCIN (CALCIUM) NASAL OINTMENT 2% 3G", packSize: "1", brand: "BACTROBAN", scanCode: "2D", maxFilling: "9", manualPickStation: "", widthMm: "", lengthMm: "", heightMm: "", miniboxItem: "Yes", gtin13: "" },
  { box: "A", binNo: "H1E1", bulkLoc: "X", itemCode: "OLAN04", drugName: "OLANZAPINE ORODISPERSIBLE TAB 10MG", packSize: "30", brand: "ZYPREXA ZYDIS", scanCode: "2D", maxFilling: "9", manualPickStation: "", widthMm: "", lengthMm: "", heightMm: "", miniboxItem: "Yes", gtin13: "" },
  { box: "A", binNo: "T9B1", bulkLoc: "X", itemCode: "PREG15", drugName: "PREGABALIN CAPSULE 25MG", packSize: "56", brand: "LYRICA", scanCode: "2D", maxFilling: "8", manualPickStation: "", widthMm: "", lengthMm: "", heightMm: "", miniboxItem: "Yes", gtin13: "" },
  { box: "A", binNo: "E2E1", bulkLoc: "X", itemCode: "SERT01", drugName: "SERTRALINE (HCL) TABLET 50MG", packSize: "28", brand: "ZOLOFT", scanCode: "2D", maxFilling: "10", manualPickStation: "", widthMm: "", lengthMm: "", heightMm: "", miniboxItem: "Yes", gtin13: "" },
  { box: "A", binNo: "H1D2", bulkLoc: "X", itemCode: "SPIO01", drugName: "SPIOLTO (OR EQUIV) RESPIMAT INHALER 2.5MCG/2.5MCG 60DOSE(S)", packSize: "1", brand: "SPIOLTO", scanCode: "2D", maxFilling: "6", manualPickStation: "", widthMm: "", lengthMm: "", heightMm: "", miniboxItem: "Yes", gtin13: "" },
  { box: "A", binNo: "H1F3", bulkLoc: "X", itemCode: "THYR02", drugName: "THYROXINE SODIUM TABLET 50MCG", packSize: "28", brand: "ELTROXIN", scanCode: "1D", maxFilling: "13", manualPickStation: "", widthMm: "", lengthMm: "", heightMm: "", miniboxItem: "Yes", gtin13: "" },
  { box: "B", binNo: "C1H1", bulkLoc: "X", itemCode: "ALEN02", drugName: "ALENDRONATE SODIUM TABLET (70MG ALENDRONIC ACID)", packSize: "12", brand: "FOSAMAX", scanCode: "2D", maxFilling: "10", manualPickStation: "", widthMm: "", lengthMm: "", heightMm: "", miniboxItem: "Yes", gtin13: "" },
  { box: "B", binNo: "D4H4", bulkLoc: "P9A1", itemCode: "ANOR01", drugName: "ANORO ELLIPTA INHALER 62.5MCG/25MCG 30DOSE(S)", packSize: "1", brand: "", scanCode: "2D", maxFilling: "5", manualPickStation: "", widthMm: "", lengthMm: "", heightMm: "", miniboxItem: "Yes", gtin13: "" },
  { box: "B", binNo: "B3H1", bulkLoc: "P6A1", itemCode: "BECL06", drugName: "BECLOMETHASONE DIPROPIONATE INHALER 50MCG/DOSE 200DOSE(S)", packSize: "1", brand: "BECOTIDE", scanCode: "1D", maxFilling: "7", manualPickStation: "", widthMm: "", lengthMm: "", heightMm: "", miniboxItem: "Yes", gtin13: "" },
  { box: "B", binNo: "D5B3", bulkLoc: "X", itemCode: "BREZ01", drugName: "BREZTRI (OR EQUIV) AEROSPHERE INHALER 160/7.2/5MCG 120DOSE(S)", packSize: "1", brand: "", scanCode: "2D", maxFilling: "5", manualPickStation: "", widthMm: "", lengthMm: "", heightMm: "", miniboxItem: "Yes", gtin13: "" },
  { box: "B", binNo: "E1G2", bulkLoc: "P3C3", itemCode: "BUDE25", drugName: "BUDESONIDE 160MCG + FORMOTEROL 4.5MCG INHALER 120DOSE(S)", packSize: "1", brand: "VANNAIR", scanCode: "1D", maxFilling: "5", manualPickStation: "", widthMm: "", lengthMm: "", heightMm: "", miniboxItem: "Yes", gtin13: "" },
  { box: "B", binNo: "D4E2", bulkLoc: "X", itemCode: "ESCI02", drugName: "ESCITALOPRAM (OXALATE) TABLET 20MG", packSize: "28", brand: "LEXAPRO", scanCode: "2D", maxFilling: "11", manualPickStation: "", widthMm: "", lengthMm: "", heightMm: "", miniboxItem: "Yes", gtin13: "" },
  { box: "B", binNo: "D4B3", bulkLoc: "P8A2", itemCode: "ESOM01", drugName: "ESOMEPRAZOLE (MAGNESIUM) TABLET 20MG", packSize: "14", brand: "NEXIUM", scanCode: "1D", maxFilling: "10", manualPickStation: "", widthMm: "", lengthMm: "", heightMm: "", miniboxItem: "Yes", gtin13: "" },
  { box: "B", binNo: "C5B2", bulkLoc: "X", itemCode: "FAKT01", drugName: "FAKTU OINTMENT 20G", packSize: "1", brand: "", scanCode: "2D", maxFilling: "10", manualPickStation: "", widthMm: "", lengthMm: "", heightMm: "", miniboxItem: "Yes", gtin13: "" },
  { box: "B", binNo: "D4H3", bulkLoc: "X", itemCode: "FINE04", drugName: "FINERENONE TABLET 20MG", packSize: "28", brand: "KERENDIA", scanCode: "1D", maxFilling: "7", manualPickStation: "", widthMm: "", lengthMm: "", heightMm: "", miniboxItem: "Yes", gtin13: "" },
  { box: "B", binNo: "D6G4", bulkLoc: "X", itemCode: "IVAB01", drugName: "IVABRADINE (HCL) TABLET 5MG", packSize: "56", brand: "CORALAN", scanCode: "2D", maxFilling: "10", manualPickStation: "", widthMm: "", lengthMm: "", heightMm: "", miniboxItem: "Yes", gtin13: "" },
  { box: "B", binNo: "D5C1", bulkLoc: "P9C1", itemCode: "METO13", drugName: "METOPROLOL CR TABLET 50MG", packSize: "14", brand: "BETALOC ZOK", scanCode: "1D", maxFilling: "12", manualPickStation: "", widthMm: "", lengthMm: "", heightMm: "", miniboxItem: "Yes", gtin13: "" },
  { box: "B", binNo: "D6G4", bulkLoc: "X", itemCode: "SOLI02", drugName: "SOLIFENACIN SUCCINATE TABLET 10MG", packSize: "30", brand: "", scanCode: "1D", maxFilling: "9", manualPickStation: "", widthMm: "", lengthMm: "", heightMm: "", miniboxItem: "Yes", gtin13: "" },
  { box: "B", binNo: "A5C2", bulkLoc: "P7B3", itemCode: "TAMS01", drugName: "TAMSULOSIN HCL PROLONGED RELEASE TAB 0.4MG", packSize: "30", brand: "HARNAL OCAS", scanCode: "1D", maxFilling: "11", manualPickStation: "", widthMm: "", lengthMm: "", heightMm: "", miniboxItem: "Yes", gtin13: "" },
  { box: "B", binNo: "D5E3", bulkLoc: "X", itemCode: "THYR03", drugName: "THYROXINE SODIUM TABLET 100MCG", packSize: "28", brand: "ELTROXIN", scanCode: "1D", maxFilling: "13", manualPickStation: "", widthMm: "", lengthMm: "", heightMm: "", miniboxItem: "Yes", gtin13: "" },
  { box: "B", binNo: "E2H2", bulkLoc: "P2D2", itemCode: "TIOT02", drugName: "TIOTROPIUM (BROMIDE) RESPIMAT INHALER 2.5MCG/DOSE 60DOSE(S)", packSize: "1", brand: "SPIRIVA RESPIMAT", scanCode: "2D", maxFilling: "6", manualPickStation: "", widthMm: "", lengthMm: "", heightMm: "", miniboxItem: "Yes", gtin13: "" },
  { box: "B", binNo: "D6D1", bulkLoc: "P9B2", itemCode: "VILD01", drugName: "VILDAGLIPTIN TABLET 50MG", packSize: "28", brand: "GALVUS", scanCode: "1D", maxFilling: "12", manualPickStation: "", widthMm: "", lengthMm: "", heightMm: "", miniboxItem: "Yes", gtin13: "" }
];

/* ==========================================================================
   2. STATE & HELPERS
   ========================================================================== */
let database = [];
let isDbUnlocked = false;
let activeDbFilter = "ALL";
let showNonMiniboxItems = false;
let gs1FieldsEnabled = true;
let checkerFieldsEnabled = true;
let sortConfig = { key: null, direction: null };
let pendingDeleteIdx = null;
let pendingImportedRecords = [];
let toastTimer = null;
let lastActiveSlotIdx = 0;

let labelPrefs = {
  printMode: "thermal",
  barcodeFormat: "gs1_qr_plain",
  preset: "76.2x50.8",
  widthMm: 76.2,
  heightMm: 50.8
};

let coverPages = [
  { id: 1, itemCode: "", searchQuery: "", lotBatch: "", expiryDate: "", tempGtin: "", acOpen: false, acIndex: -1 }
];
let nextCoverId = 2;

function sanitizeDigitsOnly(v) {
  return String(v ?? "").replace(/\D/g, "");
}

function sanitizeDecimalNumber(v) {
  const cleaned = String(v ?? "").replace(/[^0-9.]/g, "");
  const parts = cleaned.split(".");
  if (parts.length <= 1) return cleaned;
  return parts[0] + "." + parts.slice(1).join("");
}

function calculateTrackFromWidth(widthVal) {
  const s = String(widthVal ?? "").trim();
  if (!s) return "";
  const w = parseFloat(s);
  if (isNaN(w) || w > 54 || w <= 10) return "";
  if (w > 38) return "3";
  if (w > 29) return "4";
  if (w > 23) return "5";
  if (w > 19) return "6";
  if (w > 10) return "7";
  return "";
}

function isMiniboxYes(item) {
  return (item && item.miniboxItem ? item.miniboxItem : "Yes") === "Yes";
}

function normalizeRecord(rec) {
  return {
    box: String(rec.box || "A").trim().toUpperCase(),
    binNo: String(rec.binNo || "").trim().toUpperCase(),
    bulkLoc: String(rec.bulkLoc || "X").trim().toUpperCase(),
    itemCode: String(rec.itemCode || "").trim().toUpperCase(),
    drugName: String(rec.drugName || "").trim().toUpperCase(),
    brand: String(rec.brand || "").trim().toUpperCase(),
    packSize: String(rec.packSize ?? "").trim(),
    maxFilling: String(rec.maxFilling ?? "").trim(),
    scanCode: String(rec.scanCode ?? "").trim().toUpperCase(),
    manualPickStation: sanitizeDigitsOnly(rec.manualPickStation),
    widthMm: sanitizeDecimalNumber(rec.widthMm),
    lengthMm: sanitizeDecimalNumber(rec.lengthMm),
    heightMm: sanitizeDecimalNumber(rec.heightMm),
    miniboxItem: String(rec.miniboxItem || "").trim().toLowerCase() === "no" ? "No" : "Yes",
    gtin13: sanitizeDigitsOnly(rec.gtin13).slice(0, 14)
  };
}

function parseExpiryDate(ddmmyyyy) {
  const m = String(ddmmyyyy || "").trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return null;
  const dd = parseInt(m[1], 10);
  const mm = parseInt(m[2], 10);
  const yyyy = parseInt(m[3], 10);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31 || yyyy < 2000 || yyyy > 2099) return null;
  const dt = new Date(yyyy, mm - 1, dd);
  if (dt.getFullYear() !== yyyy || dt.getMonth() !== mm - 1 || dt.getDate() !== dd) return null;
  const yy = String(yyyy).slice(-2);
  return {
    display: `${m[1]}/${m[2]}/${m[3]}`,
    yymmdd: `${yy}${m[2]}${m[1]}`,
    iso: `${m[3]}-${m[2]}-${m[1]}`,
    dateObj: dt
  };
}

function evaluateExpiryStatus(ddmmyyyy) {
  const raw = String(ddmmyyyy || "").trim();
  if (!raw) return { parsed: null, isShortExpiry: false, errorMsg: "" };

  const parts = raw.split("/");
  const ddPart = parts[0] || "";
  const mmPart = parts[1] || "";

  if (ddPart.length === 2) {
    const dNum = parseInt(ddPart, 10);
    if (dNum < 1 || dNum > 31) {
      return { parsed: null, isShortExpiry: false, errorMsg: "Invalid date — use DD/MM/YYYY format" };
    }
  }
  if (mmPart.length === 2) {
    const mNum = parseInt(mmPart, 10);
    if (mNum < 1 || mNum > 12) {
      return { parsed: null, isShortExpiry: false, errorMsg: "Invalid date — use DD/MM/YYYY format" };
    }
  }

  if (raw.length === 10) {
    const parsed = parseExpiryDate(raw);
    if (!parsed) {
      return { parsed: null, isShortExpiry: false, errorMsg: "Invalid calendar date — check day/month" };
    }
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const targetMonth = today.getMonth() + 10;
    const targetYear = today.getFullYear() + Math.floor(targetMonth / 12);
    const normalizedMonth = targetMonth % 12;
    const maxDayInMonth = new Date(targetYear, normalizedMonth + 1, 0).getDate();
    const targetDay = Math.min(today.getDate(), maxDayInMonth);
    const tenMonthsFromToday = new Date(targetYear, normalizedMonth, targetDay);

    const isShort = parsed.dateObj.getTime() <= tenMonthsFromToday.getTime();
    return { parsed, isShortExpiry: isShort, errorMsg: "" };
  }

  return { parsed: null, isShortExpiry: false, errorMsg: "" };
}

function formatPrintTimestamp(d = new Date()) {
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  return `Print on ${dd}-${mm}-${yyyy} ${hh}:${min}`;
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function showToast(msg) {
  const el = document.getElementById("toastBanner");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
}

/* ==========================================================================
   3. PERSISTENCE
   ========================================================================== */
function loadDatabase() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        database = parsed.map(normalizeRecord);
        return;
      }
    }
    for (const leg of LEGACY_KEYS) {
      const lraw = localStorage.getItem(leg);
      if (lraw) {
        const lparsed = JSON.parse(lraw);
        if (Array.isArray(lparsed) && lparsed.length > 0) {
          database = lparsed.map(normalizeRecord);
          saveDatabase();
          return;
        }
      }
    }
  } catch (e) {
    console.error("Failed to load database:", e);
  }
  database = DEFAULT_DATABASE.map(normalizeRecord);
  saveDatabase();
}

function saveDatabase() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(database));
  } catch (e) {
    console.error("Failed to save database:", e);
  }
}

function detectAndApplyDeviceLayout() {
  const w = window.innerWidth || document.documentElement.clientWidth || 1280;
  const h = window.innerHeight || document.documentElement.clientHeight || 800;
  const aspect = w / Math.max(1, h);
  const isCoarse = typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;

  let layout = "pc-16x9";
  let label = "16:9 Monitor";
  if (w <= 640 || (w <= 860 && aspect <= 1.05)) {
    layout = "mobile-portrait";
    label = "Mobile Portrait";
  } else if (isCoarse && w <= 960) {
    layout = "mobile-landscape";
    label = "Mobile Landscape";
  } else if (aspect <= 1.50) {
    layout = "pc-4x3";
    label = "4:3 Monitor";
  }

  document.documentElement.dataset.deviceLayout = layout;
  const badge = document.getElementById("deviceLayoutBadge");
  if (badge) badge.textContent = label;
}

function loadPrefs() {
  try {
    showNonMiniboxItems = localStorage.getItem(SHOW_NON_MINIBOX_KEY) === "true";
    const gs1Saved = localStorage.getItem(GS1_FIELDS_ENABLED_KEY);
    gs1FieldsEnabled = gs1Saved === null ? true : gs1Saved === "true";
    const chkSaved = localStorage.getItem(CHECKER_FIELDS_ENABLED_KEY);
    checkerFieldsEnabled = chkSaved === null ? true : chkSaved === "true";
    const lPrefs = localStorage.getItem(LABEL_PREFS_KEY);
    if (lPrefs) {
      const parsed = JSON.parse(lPrefs);
      labelPrefs = { ...labelPrefs, ...parsed };
    }
  } catch (e) {
    // ignore storage read error
  }
  const cb = document.getElementById("showNonMiniboxCheckbox");
  if (cb) cb.checked = showNonMiniboxItems;
  syncCheckerToggleUI();
  applyLabelSizePrefsToDOM();
}

function saveLabelPrefs() {
  try {
    localStorage.setItem(LABEL_PREFS_KEY, JSON.stringify(labelPrefs));
  } catch (e) {
    // ignore
  }
}

function applyLabelSizePrefsToDOM() {
  const isA4 = labelPrefs.printMode === "a4";
  const w = Math.max(50, Math.min(150, Number(labelPrefs.widthMm) || 76.2));
  const h = Math.max(40, Math.min(150, Number(labelPrefs.heightMm) || 50.8));

  document.body.classList.toggle("print-mode-a4", isA4);
  document.body.classList.toggle("print-mode-thermal", !isA4);

  document.getElementById("modeBtnThermal")?.classList.toggle("active", !isA4);
  document.getElementById("modeBtnA4")?.classList.toggle("active", isA4);

  document.documentElement.style.setProperty("--label-w", `${w}mm`);
  document.documentElement.style.setProperty("--label-h", `${h}mm`);

  const dynStyle = document.getElementById("dynamicPageSizeStyle");
  if (dynStyle) {
    dynStyle.textContent = isA4
      ? `@page { size: A4 portrait; margin: 10mm; }`
      : `@page { size: ${w}mm ${h}mm; margin: 0; }`;
  }

  const modeTitle = document.getElementById("previewModeTitle");
  if (modeTitle) modeTitle.textContent = isA4 ? "A4 Cover Page Preview" : "Zebra Thermal Preview";

  const badge = document.getElementById("previewSizeBadge");
  if (badge) {
    badge.textContent = isA4
      ? "A4 Portrait (2-Up)"
      : `${w} × ${h} mm${w === 76.2 && h === 50.8 ? " (GX420t)" : ""}`;
  }

  const thermalControls = document.getElementById("thermalSizeControlsWrap");
  if (thermalControls) thermalControls.style.display = isA4 ? "none" : "flex";

  const customRow = document.getElementById("customSizeInputsRow");
  if (customRow) customRow.style.display = !isA4 && labelPrefs.preset === "custom" ? "grid" : "none";

  const dlZpl = document.getElementById("downloadZplBtn");
  const cpZpl = document.getElementById("copyZplBtn");
  const mobZpl = document.getElementById("mobileQuickZplBtn");
  if (dlZpl) dlZpl.style.display = isA4 ? "none" : "inline-flex";
  if (cpZpl) cpZpl.style.display = isA4 ? "none" : "inline-flex";
  if (mobZpl) mobZpl.style.display = isA4 ? "none" : "inline-flex";

  const hPrintSpan = document.querySelector("#headerPrintBtn span");
  if (hPrintSpan) hPrintSpan.textContent = isA4 ? "Print A4 Cover Page" : "Print Zebra Label";
  const tPrintBtn = document.getElementById("toolbarPrintBtn");
  if (tPrintBtn) tPrintBtn.textContent = isA4 ? "Print A4 Page" : "Print Label";

  const fmtSel = document.getElementById("barcodeFormatSelect");
  if (fmtSel) fmtSel.value = labelPrefs.barcodeFormat;

  const presetSel = document.getElementById("labelPresetSelect");
  if (presetSel) presetSel.value = labelPrefs.preset;

  const cw = document.getElementById("customWidthInput");
  const ch = document.getElementById("customHeightInput");
  if (cw) cw.value = String(w);
  if (ch) ch.value = String(h);
}

function generateNextUniquePlaceholderGtin14() {
  const used14 = new Set();
  database.forEach((item) => {
    const norm14 = normalizeGtin14(item.gtin13);
    if (norm14) used14.add(norm14);
    const rawDigits = sanitizeDigitsOnly(item.gtin13);
    if (rawDigits.length === 14) used14.add(rawDigits);
    if (rawDigits.length === 13) used14.add("0" + rawDigits);
  });

  for (let seq = 1; seq <= 999999999; seq++) {
    const body13 = "0200" + String(seq).padStart(9, "0");
    const check = computeMod10CheckDigit(body13);
    const full14 = body13 + check;
    if (!used14.has(full14)) return full14;
  }
  return "";
}

/* ==========================================================================
   4. NAVIGATION & LOCKING
   ========================================================================== */
function updateLockIconUI() {
  const wrap = document.getElementById("dbLockIconWrap");
  if (isDbUnlocked) {
    wrap.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 9.9-1"></path></svg>`;
  } else {
    wrap.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>`;
  }
}

function switchView(viewName) {
  const genView = document.getElementById("viewGenerator");
  const dbView = document.getElementById("viewDatabase");
  const tabGen = document.getElementById("tabBtnGenerator");
  const tabDb = document.getElementById("tabBtnDatabase");

  if (viewName === "GENERATOR") {
    genView.classList.remove("hidden");
    dbView.classList.add("hidden");
    tabGen.classList.add("active");
    tabDb.classList.remove("active");
    document.body.classList.remove("in-db-view");
    renderGeneratorWorkspace();
  } else {
    genView.classList.add("hidden");
    dbView.classList.remove("hidden");
    tabGen.classList.remove("active");
    tabDb.classList.add("active");
    document.body.classList.add("in-db-view");
    refreshDbLockScreen();
  }
}

function refreshDbLockScreen() {
  const lockedBox = document.getElementById("dbLockedScreen");
  const unlockedBox = document.getElementById("dbUnlockedWorkspace");
  if (isDbUnlocked) {
    lockedBox.style.display = "none";
    unlockedBox.style.display = "flex";
    renderDbTable();
  } else {
    lockedBox.style.display = "block";
    unlockedBox.style.display = "none";
    document.getElementById("inlinePasswordInput").value = "";
    document.getElementById("inlinePasswordError").textContent = "";
  }
}

function openPasswordModal() {
  document.getElementById("modalPasswordInput").value = "";
  document.getElementById("modalPasswordError").textContent = "";
  document.getElementById("passwordModal").classList.add("open");
  setTimeout(() => document.getElementById("modalPasswordInput").focus(), 40);
}

function closePasswordModal() {
  document.getElementById("passwordModal").classList.remove("open");
}

function attemptUnlock(pw, errorEl) {
  if (pw === DB_PASSWORD) {
    isDbUnlocked = true;
    updateLockIconUI();
    closePasswordModal();
    switchView("DATABASE");
    showToast("Database Manager unlocked");
    return true;
  }
  errorEl.textContent = "Incorrect password. Please try again.";
  return false;
}

function lockDatabase() {
  isDbUnlocked = false;
  updateLockIconUI();
  refreshDbLockScreen();
  showToast("Database Manager locked");
}

/* ==========================================================================
   5. COVER PAGE / LABEL GENERATOR & COMPACT 100x80mm PREVIEW
   ========================================================================== */
function getEligibleMiniboxItems() {
  return database.filter(isMiniboxYes);
}

function getFilteredMiniboxItems(slot) {
  const pool = getEligibleMiniboxItems();
  const q = (slot.searchQuery || "").trim().toUpperCase();
  if (!q) return pool;
  return pool.filter((item) => {
    const hay = `${item.box} ${item.itemCode} ${item.drugName} ${item.brand} ${item.binNo} ${item.gtin13}`.toUpperCase();
    return hay.includes(q);
  });
}

function buildDrugDropdownOptions(slot) {
  const pool = getEligibleMiniboxItems();
  const q = (slot.searchQuery || "").trim().toUpperCase();
  const filtered = getFilteredMiniboxItems(slot);

  let displayList = filtered;
  if (slot.itemCode && !filtered.some((i) => i.itemCode === slot.itemCode)) {
    const sel = pool.find((i) => i.itemCode === slot.itemCode);
    if (sel) displayList = [sel, ...filtered];
  }

  const promptText = q
    ? `-- Select Drug (${filtered.length} match${filtered.length === 1 ? "" : "es"}) --`
    : "-- Select Drug Item --";

  let html = `<option value="">${escapeHtml(promptText)}</option>`;
  displayList.forEach((item) => {
    const selected = item.itemCode === slot.itemCode ? " selected" : "";
    const text = `(Box ${item.box || "?"}) ${item.itemCode} — ${item.drugName}`;
    html += `<option value="${escapeHtml(item.itemCode)}"${selected}>${escapeHtml(text)}</option>`;
  });
  return html;
}

function buildAutocompleteItemsHtml(slot, idx) {
  const matches = getFilteredMiniboxItems(slot);
  if (matches.length === 0) {
    return `<div class="autocomplete-empty">No matching Minibox items found</div>`;
  }
  return matches
    .map((item, mIdx) => {
      const boxUpper = (item.box || "").toUpperCase();
      const boxCls = boxUpper === "A" ? "box-a" : boxUpper === "B" ? "box-b" : "";
      const activeCls = mIdx === slot.acIndex ? " active" : "";
      return `
        <div class="autocomplete-item${activeCls}" data-action="pick-suggestion" data-slot="${idx}" data-code="${escapeHtml(item.itemCode)}">
          <div class="autocomplete-item-top">
            <span class="ac-box-badge ${boxCls}">(Box ${escapeHtml(item.box || "?")})</span>
            <span class="ac-code">${escapeHtml(item.itemCode)}</span>
            ${item.brand ? `<span class="ac-brand">${escapeHtml(item.brand)}</span>` : ""}
          </div>
          <div class="ac-name">${escapeHtml(item.drugName)}</div>
        </div>
      `;
    })
    .join("");
}

function updateSlotExpiryAlertDOM(card, expiryText) {
  const holder = card.querySelector('[data-role="expiry-alert-holder"]');
  if (!holder) return;
  const expStatus = evaluateExpiryStatus(expiryText);
  if (expStatus.errorMsg) {
    holder.innerHTML = `<div class="expiry-alert-box is-invalid">&#9888; ${escapeHtml(expStatus.errorMsg)}</div>`;
  } else if (expStatus.isShortExpiry) {
    holder.innerHTML = `<div class="expiry-alert-box is-short">&#9888; NOTE: SHORT EXPIRY (&le; 10 months)</div>`;
  } else {
    holder.innerHTML = "";
  }
}

function getEffectiveGtinForSlot(slot, item) {
  if (item && sanitizeDigitsOnly(item.gtin13)) return item.gtin13;
  return sanitizeDigitsOnly(slot.tempGtin || "");
}

function renderLeftPanels() {
  const listEl = document.getElementById("dynamicPanelsList");
  listEl.innerHTML = "";
  const miniboxPool = getEligibleMiniboxItems();

  coverPages.forEach((slot, idx) => {
    const item = miniboxPool.find((i) => i.itemCode === slot.itemCode) || null;
    if (slot.itemCode && !item) slot.itemCode = "";

    const card = document.createElement("div");
    card.className = "cover-input-card";
    card.dataset.slot = String(idx);

    const extraBtnsHtml =
      idx > 0
        ? `<button type="button" class="btn btn-sm" data-action="copy-prev" data-slot="${idx}">Copy Prev</button>
           <button type="button" class="btn btn-danger btn-sm" data-action="remove-slot" data-slot="${idx}">Remove</button>`
        : "";

    let gs1SidebarFieldsHtml = "";
    if (gs1FieldsEnabled) {
      const effectiveGtin = getEffectiveGtinForSlot(slot, item);
      const gInfo = classifyGtin(effectiveGtin);
      const expStatus = evaluateExpiryStatus(slot.expiryDate);

      let alertHtml = "";
      if (expStatus.errorMsg) {
        alertHtml = `<div class="expiry-alert-box is-invalid">&#9888; ${escapeHtml(expStatus.errorMsg)}</div>`;
      } else if (expStatus.isShortExpiry) {
        alertHtml = `<div class="expiry-alert-box is-short">&#9888; NOTE: SHORT EXPIRY (&le; 10 months)</div>`;
      }

      const needsGtinHelper = item && !gInfo.isValid;
      const gtinQuickHelperHtml = needsGtinHelper
        ? `<div class="gtin-quick-fix">
             <button type="button" class="btn btn-sm btn-primary" data-action="assign-placeholder-gtin" data-slot="${idx}">
               Assign Placeholder GTIN (0200...)
             </button>
             <input type="text" inputmode="numeric" maxlength="14" class="form-control" style="flex:1; min-width:130px; min-height:32px; font-family:var(--font-mono); font-size:12px;"
               data-action="temp-gtin-input" data-slot="${idx}" placeholder="Or type GTIN-13/14..." value="${escapeHtml(slot.tempGtin || "")}">
           </div>`
        : "";

      gs1SidebarFieldsHtml = `
        <div class="field-group">
          <div class="field-label-row">
            <label class="field-label">Saved GTIN (AI 01)</label>
            <span class="status-badge ${gInfo.badgeClass}">${escapeHtml(gInfo.label)}</span>
          </div>
          <div class="gtin-readonly-box ${effectiveGtin ? "" : "is-empty"}">
            <span>${effectiveGtin ? escapeHtml(effectiveGtin) : "No GTIN saved for this drug"}</span>
            ${gInfo.isValid ? `<span class="gtin-ai-sub">AI 01: ${escapeHtml(gInfo.gtin14)}</span>` : ""}
          </div>
          ${gtinQuickHelperHtml}
        </div>

        <div class="two-col-row">
          <div class="field-group">
            <label class="field-label">Lot / Batch (AI 10)</label>
            <input type="text" class="form-control mono-bold" data-action="lot-input" data-slot="${idx}"
              placeholder="Scan or type LOT..."
              value="${escapeHtml(slot.lotBatch)}">
          </div>

          <div class="field-group">
            <label class="field-label">Expiry (DD/MM/YYYY)</label>
            <div class="expiry-input-wrap">
              <input type="text" inputmode="numeric" maxlength="10" class="form-control mono-bold" data-action="expiry-text" data-slot="${idx}"
                placeholder="DD/MM/YYYY"
                value="${escapeHtml(slot.expiryDate)}">
              <label class="date-picker-btn" title="Pick expiry date from calendar">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect>
                  <line x1="16" y1="2" x2="16" y2="6"></line>
                  <line x1="8" y1="2" x2="8" y2="6"></line>
                  <line x1="3" y1="10" x2="21" y2="10"></line>
                </svg>
                <input type="date" class="hidden-date-input" data-action="expiry-picker" data-slot="${idx}"
                  value="${expStatus.parsed ? expStatus.parsed.iso : ""}">
              </label>
            </div>
          </div>
        </div>
        <div data-role="expiry-alert-holder">${alertHtml}</div>
      `;
    }

    const scanBtnLabel = gs1FieldsEnabled
      ? "Scan Box with Camera (Auto ID, Batch &amp; Expiry)"
      : "Scan Box with Camera (Auto-Identify Drug)";

    card.innerHTML = `
      <div class="cover-input-card-header">
        <span class="cover-input-title">LABEL #${idx + 1}</span>
        <div class="cover-input-card-actions">
          ${extraBtnsHtml}
          <button type="button" class="btn btn-sm" data-action="clear-slot" data-slot="${idx}">Clear</button>
        </div>
      </div>

      <button type="button" class="btn-scan-hero" data-action="open-camera-ocr" data-slot="${idx}">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path>
          <circle cx="12" cy="13" r="4"></circle>
        </svg>
        <span>${scanBtnLabel}</span>
      </button>

      <div class="field-group">
        <label class="field-label">Search Drug Item</label>
        <div class="search-input-wrap">
          <input type="text" class="form-control" data-action="search-drug" data-slot="${idx}"
            placeholder="Type Item Code, Drug Name, Brand, Bin..."
            autocomplete="off"
            value="${escapeHtml(slot.searchQuery)}">
          ${slot.searchQuery ? `<button type="button" class="search-clear-btn" data-action="clear-search" data-slot="${idx}" title="Clear search">&times;</button>` : ""}
          <div class="autocomplete-dropdown ${slot.acOpen ? "open" : ""}" data-role="ac-dropdown">
            ${buildAutocompleteItemsHtml(slot, idx)}
          </div>
        </div>
      </div>

      <div class="field-group">
        <label class="field-label">Select Drug Item (Minibox List)</label>
        <select class="form-control" data-action="select-drug" data-slot="${idx}">
          ${buildDrugDropdownOptions(slot)}
        </select>
      </div>

      ${gs1SidebarFieldsHtml}
    `;

    listEl.appendChild(card);
  });
}

function buildCompactLabelElement(idx, miniboxPool, tsNow) {
  const slot = coverPages[idx];
  const item = miniboxPool.find((i) => i.itemCode === slot.itemCode) || null;

  const wrap = document.createElement("div");
  wrap.className = "label-sheet-wrap";

  const card = document.createElement("article");
  const isLargeLabel = Number(labelPrefs.widthMm) >= 95 || Number(labelPrefs.heightMm) >= 70;
  card.className = isLargeLabel ? "label-card label-lg" : "label-card";

  const itemCodeDisplay = item ? escapeHtml(item.itemCode || "—") : "—";
  const boxUpper = item ? (item.box || "").trim().toUpperCase() : "";
  const boxDisplay = escapeHtml(boxUpper || "—");
  const boxClass = boxUpper === "A" ? "box-a" : boxUpper === "B" ? "box-b" : "";

  let drugNameSizeCls = "";
  let drugNameHtml = `<div class="lb-drug-name is-placeholder">Select drug item &amp; scan box</div>`;
  if (item) {
    const brandText = item.brand ? ` [${item.brand}]` : "";
    const totalLen = (item.drugName || "").length + brandText.length;
    if (totalLen > 52) drugNameSizeCls = "name-xs";
    else if (totalLen > 36) drugNameSizeCls = "name-sm";
    drugNameHtml =
      `<div class="lb-drug-name ${drugNameSizeCls}">${escapeHtml(item.drugName)}` +
      (item.brand ? `<span class="lb-brand-inline">[${escapeHtml(item.brand)}]</span>` : "") +
      `</div>`;
  }

  const maxFill = item ? escapeHtml(item.maxFilling || "—") : "—";
  const packSize = item ? escapeHtml(item.packSize || "—") : "—";
  const scanCode = item ? escapeHtml(item.scanCode || "—") : "—";
  const binNo = item ? escapeHtml(item.binNo || "—") : "—";
  const bulkLoc = item ? escapeHtml(item.bulkLoc || "—") : "—";
  const locSummary = item ? `${binNo} / ${bulkLoc}` : "—";

  const lotClean = String(slot.lotBatch || "").trim().toUpperCase().replace(/\s+/g, "").slice(0, 20);
  const expStatus = evaluateExpiryStatus(slot.expiryDate);
  const expParsed = expStatus.parsed;
  const effectiveGtin = getEffectiveGtinForSlot(slot, item);
  const gInfo = classifyGtin(effectiveGtin);

  const lotDisplay = escapeHtml(lotClean || "—");
  const lotCompactCls = lotClean.length > 10 ? "val-compact" : "";
  const expDisplay = expParsed ? escapeHtml(expParsed.display) : slot.expiryDate ? escapeHtml(slot.expiryDate) : "—";
  const shortTagHtml = expStatus.isShortExpiry ? `<span class="lb-short-tag">SHORT</span>` : "";

  const canGenerate2D = Boolean(gs1FieldsEnabled && item && gInfo.isValid && lotClean && expParsed);

  let qrBoxHtml = "";
  if (!gs1FieldsEnabled) {
    qrBoxHtml = `
      <div class="lb-qr-box is-empty">
        <div class="lb-qr-empty-msg">GS1 2D<br>OFF</div>
      </div>`;
  } else if (canGenerate2D) {
    qrBoxHtml = `
      <div class="lb-qr-box">
        <div class="lb-qr-canvas-holder" data-role="qr-holder"></div>
      </div>`;
  } else {
    let reason = "Scan Lot<br>&amp; Expiry";
    if (item && !gInfo.isValid) {
      reason = "Need GTIN<br>for 2D";
    }
    qrBoxHtml = `
      <div class="lb-qr-box is-empty">
        <div class="lb-qr-empty-msg">${reason}</div>
      </div>`;
  }

  card.innerHTML = `
    <div class="label-inner-frame">
      <div class="lb-top-row">
        <div class="lb-code-group">
          <div class="lb-code-box">${itemCodeDisplay}</div>
        </div>
        <div class="lb-loc-strip" title="Bin / Buffer">${locSummary}</div>
        <div class="lb-box-group">
          <div class="lb-box-val ${boxClass}">BOX ${boxDisplay}</div>
        </div>
      </div>

      <div class="lb-drug-box">
        ${drugNameHtml}
      </div>

      <div class="lb-main-grid">
        <table class="lb-info-table">
          <tr>
            <td class="lb-kv-lbl">LOT</td>
            <td class="lb-kv-val ${lotCompactCls}">${lotDisplay}</td>
          </tr>
          <tr>
            <td class="lb-kv-lbl">EXP</td>
            <td class="lb-kv-val">
              <div class="lb-exp-cell-inner">
                ${shortTagHtml}
                <span>${expDisplay}</span>
              </div>
            </td>
          </tr>
          <tr>
            <td colspan="2">
              <div class="lb-stock-row">
                <span>Max:<strong>${maxFill}</strong></span>
                <span>Pk:<strong>${packSize}</strong></span>
                <span><strong>${scanCode}</strong></span>
              </div>
            </td>
          </tr>
        </table>

        ${qrBoxHtml}
      </div>

      <div class="lb-footer-row">
        <div class="lb-print-ts">${escapeHtml(tsNow)}</div>
        ${
          checkerFieldsEnabled
            ? `<div class="lb-sign-group">
          <div class="lb-checker-item">
            <span class="lb-checker-lbl">1st</span>
            <span class="lb-checker-line"></span>
          </div>
          <div class="lb-checker-item">
            <span class="lb-checker-lbl">2nd</span>
            <span class="lb-checker-line"></span>
          </div>
        </div>`
            : ""
        }
      </div>
    </div>
  `;

  if (canGenerate2D) {
    const holder = card.querySelector('[data-role="qr-holder"]');
    if (holder) {
      try {
        const canvas = document.createElement("canvas");
        renderGs1BarcodeToCanvas(canvas, {
          gtin14: gInfo.gtin14,
          yymmdd: expParsed.yymmdd,
          lot: lotClean,
          format: labelPrefs.barcodeFormat
        });
        holder.appendChild(canvas);
      } catch (err) {
        console.error("2D Barcode error:", err);
        holder.textContent = "Barcode Error";
      }
    }
  }

  wrap.appendChild(card);
  return wrap;
}

function buildA4CoverCardElement(idx, miniboxPool, tsNow) {
  const slot = coverPages[idx];
  const item = miniboxPool.find((i) => i.itemCode === slot.itemCode) || null;

  const card = document.createElement("article");
  card.className = gs1FieldsEnabled ? "cover-card gs1-enabled" : "cover-card";

  let itemCodeDisplay = "—";
  let boxDisplay = "—";
  let boxClass = "";
  let drugNameHtml = `<div class="cp-drug-name is-placeholder">Select an item from the left panel</div>`;
  let maxFillDisplay = "—";
  let packSizeDisplay = "—";
  let scanCodeDisplay = "—";
  let binDisplay = "—";
  let bulkDisplay = "—";

  if (item) {
    itemCodeDisplay = escapeHtml(item.itemCode || "—");
    const boxUpper = (item.box || "").trim().toUpperCase();
    boxDisplay = escapeHtml(boxUpper || "—");
    if (boxUpper === "A") boxClass = "box-a";
    else if (boxUpper === "B") boxClass = "box-b";
    drugNameHtml =
      `<div class="cp-drug-name">${escapeHtml(item.drugName)}</div>` +
      (item.brand ? `<div class="cp-brand-pill">${escapeHtml(item.brand)}</div>` : "");
    maxFillDisplay = escapeHtml(item.maxFilling || "—");
    packSizeDisplay = escapeHtml(item.packSize || "—");
    scanCodeDisplay = escapeHtml(item.scanCode || "—");
    binDisplay = escapeHtml(item.binNo || "—");
    bulkDisplay = escapeHtml(item.bulkLoc || "—");
  }

  const a4CheckerHtml = checkerFieldsEnabled
    ? `<div class="cp-sign-group">
        <div class="cp-checker-item">
          <span class="cp-checker-lbl">1st Checker</span>
          <span class="cp-checker-line"></span>
        </div>
        <div class="cp-checker-item">
          <span class="cp-checker-lbl">2nd Checker</span>
          <span class="cp-checker-line"></span>
        </div>
      </div>`
    : "";

  if (!gs1FieldsEnabled) {
    card.innerHTML = `
      <div class="cp-top-row">
        <div class="cp-code-group">
          <span class="cp-top-label">Item Code:</span>
          <div class="cp-code-box">${itemCodeDisplay}</div>
        </div>
        <div class="cp-box-group">
          <span class="cp-top-label">BOX:</span>
          <div class="cp-box-val ${boxClass}">${boxDisplay}</div>
        </div>
      </div>

      <div class="cp-drug-box">${drugNameHtml}</div>

      <div class="cp-bottom-grid">
        <table class="cp-info-table">
          <tr><td class="cp-info-lbl">Max. per fill:</td><td class="cp-info-val">${maxFillDisplay}</td></tr>
          <tr><td class="cp-info-lbl">Pack Size:</td><td class="cp-info-val">${packSizeDisplay}</td></tr>
          <tr><td class="cp-info-lbl">Scan Code:</td><td class="cp-info-val">${scanCodeDisplay}</td></tr>
        </table>
        <table class="cp-info-table">
          <tr><td class="cp-info-lbl">Item location:</td><td class="cp-info-val">${binDisplay}</td></tr>
          <tr><td class="cp-info-lbl">Buffer Location:</td><td class="cp-info-val">${bulkDisplay}</td></tr>
        </table>
      </div>

      <div class="cp-footer-row ${checkerFieldsEnabled ? "has-checker" : ""}">
        <div class="cp-print-timestamp">${escapeHtml(tsNow)}</div>
        ${a4CheckerHtml}
      </div>
    `;
    return card;
  }

  const lotClean = String(slot.lotBatch || "").trim().toUpperCase().replace(/\s+/g, "").slice(0, 20);
  const expStatus = evaluateExpiryStatus(slot.expiryDate);
  const expParsed = expStatus.parsed;
  const effectiveGtin = getEffectiveGtinForSlot(slot, item);
  const gInfo = classifyGtin(effectiveGtin);

  const lotDisplay = escapeHtml(lotClean || "—");
  const expiryDisplay = expParsed ? escapeHtml(expParsed.display) : slot.expiryDate ? escapeHtml(slot.expiryDate) : "—";
  const canGenerateQr = Boolean(item && gInfo.isValid && lotClean && expParsed);

  let qrBoxHtml = "";
  if (canGenerateQr) {
    const tagLabel =
      labelPrefs.barcodeFormat === "gs1_datamatrix"
        ? "GS1 DATAMATRIX"
        : labelPrefs.barcodeFormat === "gs1_qr_fnc1"
          ? "GS1 QR (FNC1)"
          : "GS1 QR SCAN";
    qrBoxHtml = `
      <div class="cp-qr-box">
        <div class="cp-qr-canvas-holder" data-role="a4-qr-holder"></div>
        <div class="cp-qr-meta">
          <span class="cp-qr-tag">${escapeHtml(tagLabel)}</span>
          <div class="cp-qr-line">(01) ${escapeHtml(gInfo.gtin14)}</div>
          <div class="cp-qr-line">(17) ${escapeHtml(expParsed.yymmdd)}</div>
          <div class="cp-qr-line">EXP: ${escapeHtml(expParsed.display)}</div>
          <div class="cp-qr-line">(10) ${escapeHtml(lotClean)}</div>
        </div>
      </div>`;
  } else {
    let reason = "Select item, Lot &amp; Expiry<br>to generate 2D barcode";
    if (item && !gInfo.isValid) {
      reason = "Assign or enter GTIN<br>to generate 2D barcode";
    } else if (item && gInfo.isValid && (!lotClean || !expParsed)) {
      reason = "Scan or enter Lot &amp; Expiry<br>to generate 2D barcode";
    }
    qrBoxHtml = `
      <div class="cp-qr-box is-empty">
        <div class="cp-qr-empty-msg">${reason}</div>
      </div>`;
  }

  const shortExpiryHtml = expStatus.isShortExpiry
    ? `<span class="cp-short-expiry-tag">NOTE: SHORT EXPIRY</span>`
    : "";

  card.innerHTML = `
    <div class="cp-top-row">
      <div class="cp-code-group">
        <span class="cp-top-label">Item Code:</span>
        <div class="cp-code-box">${itemCodeDisplay}</div>
      </div>
      <div class="cp-box-group">
        <span class="cp-top-label">BOX:</span>
        <div class="cp-box-val ${boxClass}">${boxDisplay}</div>
      </div>
    </div>

    <div class="cp-drug-box">${drugNameHtml}</div>

    <div class="cp-bottom-grid">
      <table class="cp-info-table">
        <tr><td class="cp-info-lbl">Max. per fill:</td><td class="cp-info-val">${maxFillDisplay}</td></tr>
        <tr><td class="cp-info-lbl">Pack Size:</td><td class="cp-info-val">${packSizeDisplay}</td></tr>
        <tr><td class="cp-info-lbl">Scan Code:</td><td class="cp-info-val">${scanCodeDisplay}</td></tr>
      </table>

      <table class="cp-info-table">
        <tr><td class="cp-info-lbl">Item location:</td><td class="cp-info-val">${binDisplay}</td></tr>
        <tr><td class="cp-info-lbl">Buffer Location:</td><td class="cp-info-val">${bulkDisplay}</td></tr>
        <tr><td class="cp-info-lbl">Lot / Batch:</td><td class="cp-info-val">${lotDisplay}</td></tr>
        <tr><td class="cp-info-lbl">Expiry Date:</td><td class="cp-info-val">${expiryDisplay}</td></tr>
      </table>

      ${qrBoxHtml}
    </div>

    <div class="cp-below-grid-band">
      <div></div>
      <div class="cp-short-expiry-slot">${shortExpiryHtml}</div>
      <div></div>
    </div>

    <div class="cp-footer-row ${checkerFieldsEnabled ? "has-checker" : ""}">
      <div class="cp-print-timestamp">${escapeHtml(tsNow)}</div>
      ${a4CheckerHtml}
    </div>
  `;

  if (canGenerateQr) {
    const holder = card.querySelector('[data-role="a4-qr-holder"]');
    if (holder) {
      try {
        const canvas = document.createElement("canvas");
        renderGs1BarcodeToCanvas(canvas, {
          gtin14: gInfo.gtin14,
          yymmdd: expParsed.yymmdd,
          lot: lotClean,
          format: labelPrefs.barcodeFormat
        });
        holder.appendChild(canvas);
      } catch (err) {
        console.error("A4 2D Barcode error:", err);
        holder.textContent = "Barcode Error";
      }
    }
  }

  return card;
}

function renderPreviewSheets() {
  const container = document.getElementById("previewSheetsContainer");
  const summaryEl = document.getElementById("previewSummaryText");
  container.innerHTML = "";

  const tsNow = formatPrintTimestamp(new Date());
  const miniboxPool = getEligibleMiniboxItems();

  if (labelPrefs.printMode === "a4") {
    const sheetCount = Math.ceil(coverPages.length / 2);
    summaryEl.textContent = `${coverPages.length} Cover Page${coverPages.length === 1 ? "" : "s"} • ${sheetCount} A4 Sheet${sheetCount === 1 ? "" : "s"}`;
    for (let s = 0; s < sheetCount; s++) {
      const sheetEl = document.createElement("div");
      sheetEl.className = "a4-sheet";
      sheetEl.appendChild(buildA4CoverCardElement(s * 2, miniboxPool, tsNow));
      if (s * 2 + 1 < coverPages.length) {
        const divider = document.createElement("div");
        divider.className = "cut-divider";
        divider.innerHTML = `<span class="cut-divider-label">CUT ALONG DASHED LINE</span>`;
        sheetEl.appendChild(divider);
        sheetEl.appendChild(buildA4CoverCardElement(s * 2 + 1, miniboxPool, tsNow));
      }
      container.appendChild(sheetEl);
    }
    return;
  }

  summaryEl.textContent = `${coverPages.length} Label${coverPages.length === 1 ? "" : "s"}`;
  coverPages.forEach((_, idx) => {
    container.appendChild(buildCompactLabelElement(idx, miniboxPool, tsNow));
  });
}

function renderGeneratorWorkspace() {
  renderLeftPanels();
  renderPreviewSheets();
}

function triggerPrint() {
  const tsNow = formatPrintTimestamp(new Date());
  document.querySelectorAll(".lb-print-ts, .cp-print-timestamp").forEach((el) => {
    el.textContent = tsNow;
  });
  window.print();
}

function exportLabelsToZpl(copyToClipboard = false) {
  const miniboxPool = getEligibleMiniboxItems();
  const tsNow = formatPrintTimestamp(new Date());
  const zplDocs = coverPages.map((slot) => {
    const item = miniboxPool.find((i) => i.itemCode === slot.itemCode) || {};
    const effectiveGtin = getEffectiveGtinForSlot(slot, item);
    const gInfo = classifyGtin(effectiveGtin);
    const expStatus = evaluateExpiryStatus(slot.expiryDate);
    const expParsed = expStatus.parsed;
    const lotClean = String(slot.lotBatch || "").trim().toUpperCase().replace(/\s+/g, "").slice(0, 20);

    return generateZplLabel(
      {
        itemCode: item.itemCode || "",
        box: item.box || "",
        drugName: item.drugName || "UNSELECTED DRUG ITEM",
        brand: item.brand || "",
        maxFilling: item.maxFilling || "-",
        packSize: item.packSize || "-",
        scanCode: item.scanCode || "-",
        binNo: item.binNo || "-",
        bulkLoc: item.bulkLoc || "-",
        lot: gs1FieldsEnabled ? lotClean : "",
        expiryDisplay: gs1FieldsEnabled ? (expParsed ? expParsed.display : slot.expiryDate || "-") : "-",
        yymmdd: gs1FieldsEnabled && expParsed ? expParsed.yymmdd : "",
        gtin14: gs1FieldsEnabled && gInfo.isValid ? gInfo.gtin14 : "",
        isShortExpiry: gs1FieldsEnabled && expStatus.isShortExpiry
      },
      {
        widthMm: labelPrefs.widthMm,
        heightMm: labelPrefs.heightMm,
        barcodeFormat: labelPrefs.barcodeFormat,
        printTimestamp: tsNow,
        showChecker: checkerFieldsEnabled
      }
    );
  });

  const combined = zplDocs.join("\n\n");
  if (copyToClipboard) {
    navigator.clipboard
      .writeText(combined)
      .then(() => showToast("ZPL II commands copied to clipboard"))
      .catch(() => showToast("Clipboard blocked — use Download ZPL instead"));
    return;
  }

  const blob = new Blob([combined], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `Pharmacy_Zebra_${labelPrefs.widthMm}x${labelPrefs.heightMm}mm.zpl`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast(`Downloaded ZPL file (${coverPages.length} label${coverPages.length === 1 ? "" : "s"})`);
}

/* ==========================================================================
   6. SMART LIVE AUTO-RECOGNITION SCANNER MODAL CONTROLLER
   ========================================================================== */
const LIVE_AUTO_ROI = { x: 0.06, y: 0.16, w: 0.88, h: 0.68 };
const CAPTURE_FREEZE_ROI = { x: 0.08, y: 0.22, w: 0.84, h: 0.56 };

const scannerState = {
  targetSlotIdx: 0,
  sessionToken: 0,
  camController: null,
  facingMode: "environment",
  capturedCanvas: null, // original cropped canvas before preprocessing
  rotationDeg: 0,
  preprocessMode: "contrast",
  isBusy: false,
  autoScanEnabled: true,
  liveLoopActive: false,
  liveLoopTimer: null,
  fastTickBusy: false,
  ocrTickBusy: false,
  prevLuma: null,
  drugLatched: false,
  drugPreselected: false,
  lotLatched: false,
  expLatched: false,
  detectedGtin14: "",
  visualCandCode: "",
  visualCandCount: 0,
  ocrLotCand: "",
  ocrLotCount: 0,
  ocrExpCand: "",
  ocrExpCount: 0,
  pendingSwitchCode: ""
};

function setScannerProgress(visible, text = "", pct = 0) {
  const wrap = document.getElementById("ocrProgressWrap");
  const lbl = document.getElementById("ocrProgressLabel");
  const pctEl = document.getElementById("ocrProgressPct");
  const fill = document.getElementById("ocrProgressFill");
  wrap.style.display = visible ? "flex" : "none";
  if (visible) {
    lbl.textContent = text;
    const p = Math.max(0, Math.min(100, Math.round(pct * 100)));
    pctEl.textContent = `${p}%`;
    fill.style.width = `${p}%`;
  }
}

function populateScannerDrugSelect(selectedCode = "") {
  const sel = document.getElementById("ocrDrugResultSelect");
  if (!sel) return;
  const pool = getEligibleMiniboxItems();
  let html = `<option value="">-- Auto-Detecting Drug Box (or Select Manually)... --</option>`;
  pool.forEach((item) => {
    const selected = item.itemCode === selectedCode ? " selected" : "";
    const label = `(Box ${item.box || "?"}) ${item.itemCode} — ${item.drugName}`;
    html += `<option value="${escapeHtml(item.itemCode)}"${selected}>${escapeHtml(label)}</option>`;
  });
  sel.innerHTML = html;
  if (selectedCode) sel.value = selectedCode;
}

function updateEngineBadge(engineUsed) {
  const el = document.getElementById("ocrEngineBadge");
  if (!el) return;
  if (!engineUsed) {
    el.style.display = "none";
    return;
  }
  el.style.display = "inline-flex";
  if (engineUsed === "gs1_2d") {
    el.className = "status-badge badge-green";
    el.textContent = "GS1 2D Barcode";
  } else if (engineUsed === "paddle") {
    el.className = "status-badge badge-purple";
    el.textContent = "PaddleOCR Neural";
  } else {
    el.className = "status-badge badge-gray";
    el.textContent = "Tesseract Fallback";
  }
}

function updateLiveScanHud(text = null, isReady = false) {
  const hud = document.getElementById("liveScanHud");
  const hudTxt = document.getElementById("liveScanHudText");
  const roiFrame = document.getElementById("scannerRoiFrame");
  const roiHint = document.querySelector("#scannerRoiFrame .roi-hint");
  if (!hud || !hudTxt) return;

  const allDone =
    scannerState.drugLatched &&
    (!gs1FieldsEnabled || (scannerState.lotLatched && scannerState.expLatched));

  if (roiFrame) roiFrame.classList.toggle("is-all-latched", allDone);
  hud.classList.toggle("is-ready", Boolean(isReady || allDone));

  const pickedCode = document.getElementById("ocrDrugResultSelect")?.value || "";

  if (text) {
    hudTxt.textContent = text;
  } else if (allDone) {
    hudTxt.textContent = "All Info Logged — Tap Apply";
    if (roiHint) roiHint.textContent = "Ready — Tap Apply or Re-scan Lot & Exp if needed";
  } else if (!scannerState.autoScanEnabled) {
    hudTxt.textContent = "Auto-Scan Paused — Tap Freeze or Toggle ON";
  } else if (!scannerState.drugLatched) {
    hudTxt.textContent = "Step 1/2: Show Drug Box to Identify Item...";
    if (roiHint) roiHint.textContent = "Step 1: Aim at front/barcode/ref photo of drug box (or 2D code)";
  } else {
    hudTxt.textContent = `Step 2/2: ${pickedCode || "Drug"} ready — Aim at LOT & EXP flap`;
    if (roiHint) roiHint.textContent = "Step 2: Frame BOTH LOT/Batch & EXP together (or 2D DataMatrix)";
  }
}

function updateLatchUI() {
  const drugSel = document.getElementById("ocrDrugResultSelect");
  const lotIn = document.getElementById("ocrLotResultInput");
  const expIn = document.getElementById("ocrExpResultInput");
  const drugLockBtn = document.getElementById("ocrDrugLockBtn");
  const lotLockBtn = document.getElementById("ocrLotLockBtn");
  const expLockBtn = document.getElementById("ocrExpLockBtn");
  const autoBtn = document.getElementById("toggleAutoScanBtn");

  if (drugSel) drugSel.classList.toggle("is-latched", scannerState.drugLatched);
  if (lotIn) lotIn.classList.toggle("is-latched", scannerState.lotLatched);
  if (expIn) expIn.classList.toggle("is-latched", scannerState.expLatched);

  if (drugLockBtn) {
    drugLockBtn.classList.toggle("is-locked", scannerState.drugLatched);
    drugLockBtn.textContent = scannerState.drugLatched ? "Locked" : "Auto";
  }
  if (lotLockBtn) {
    lotLockBtn.classList.toggle("is-locked", scannerState.lotLatched);
    lotLockBtn.textContent = scannerState.lotLatched ? "Locked" : "Auto";
  }
  if (expLockBtn) {
    expLockBtn.classList.toggle("is-locked", scannerState.expLatched);
    expLockBtn.textContent = scannerState.expLatched ? "Locked" : "Auto";
  }

  if (autoBtn) {
    autoBtn.textContent = scannerState.autoScanEnabled ? "Auto-Scan: ON" : "Auto-Scan: OFF";
    autoBtn.classList.toggle("btn-primary", scannerState.autoScanEnabled);
  }

  const allDone =
    scannerState.drugLatched &&
    (!gs1FieldsEnabled || (scannerState.lotLatched && scannerState.expLatched));
  const confBadge = document.getElementById("ocrConfidenceBadge");
  if (allDone && confBadge) {
    confBadge.className = "status-badge badge-green";
    confBadge.textContent = "Ready — Tap Apply";
  }

  updateLiveScanHud();
}

function showDrugSwitchSuggestion(code, sourceLabel) {
  const promptEl = document.getElementById("ocrDrugSwitchPrompt");
  if (!promptEl) return;
  const item = getEligibleMiniboxItems().find((i) => i.itemCode === code);
  if (!item) return;
  scannerState.pendingSwitchCode = code;
  promptEl.style.display = "flex";
  promptEl.innerHTML =
    `<span>Detected box looks like <strong>${escapeHtml(item.itemCode)}</strong> (${escapeHtml(item.brand || item.drugName)}) via ${escapeHtml(sourceLabel)}.</span>` +
    `<button type="button" class="btn btn-sm btn-primary" data-action="accept-drug-switch">Switch to ${escapeHtml(item.itemCode)}</button>`;
}

function hideDrugSwitchSuggestion() {
  const promptEl = document.getElementById("ocrDrugSwitchPrompt");
  if (promptEl) {
    promptEl.style.display = "none";
    promptEl.innerHTML = "";
  }
  scannerState.pendingSwitchCode = "";
}

function latchDrugItem(itemCode, sourceLabel, badgeClass = "badge-green", allowOverridePreselected = true) {
  const code = String(itemCode || "").trim().toUpperCase();
  if (!code) return false;
  const item = getEligibleMiniboxItems().find((i) => i.itemCode === code);
  if (!item) return false;

  const sel = document.getElementById("ocrDrugResultSelect");
  const badge = document.getElementById("ocrDrugMatchBadge");

  if (scannerState.drugLatched) {
    if (scannerState.drugPreselected && allowOverridePreselected && sel && sel.value !== code) {
      showDrugSwitchSuggestion(code, sourceLabel);
    }
    return false;
  }

  if (sel) sel.value = code;
  scannerState.drugLatched = true;
  scannerState.drugPreselected = false;
  hideDrugSwitchSuggestion();

  if (badge) {
    badge.className = `status-badge ${badgeClass}`;
    badge.textContent = sourceLabel;
  }
  const subtitle = document.getElementById("scannerTargetDrugLabel");
  if (subtitle) {
    subtitle.textContent = `Label #${scannerState.targetSlotIdx + 1}: ${item.itemCode} — ${item.drugName}`;
  }
  updateLatchUI();
  return true;
}

function latchLotValue(lot, alts = []) {
  const clean = String(lot || "").trim().toUpperCase();
  if (!clean || scannerState.lotLatched) return false;
  const lotInput = document.getElementById("ocrLotResultInput");
  if (lotInput) lotInput.value = clean;
  scannerState.lotLatched = true;

  const lotAltsWrap = document.getElementById("ocrLotAltsWrap");
  if (lotAltsWrap) {
    const validAlts = Array.isArray(alts) ? alts.filter((a) => a && a !== clean) : [];
    if (validAlts.length > 0) {
      lotAltsWrap.style.display = "flex";
      lotAltsWrap.innerHTML =
        `<span class="ocr-alts-label">Also possible:</span>` +
        validAlts
          .map((alt) => `<button type="button" class="ocr-alt-chip" data-alt-lot="${escapeHtml(alt)}">${escapeHtml(alt)}</button>`)
          .join("");
    } else {
      lotAltsWrap.style.display = "none";
      lotAltsWrap.innerHTML = "";
    }
  }
  updateLatchUI();
  return true;
}

function latchExpValue(expDisplay) {
  const clean = String(expDisplay || "").trim();
  if (!clean || scannerState.expLatched) return false;
  const expInput = document.getElementById("ocrExpResultInput");
  if (expInput) expInput.value = clean;
  scannerState.expLatched = true;
  updateLatchUI();
  return true;
}

function resetBoxIdLatch() {
  scannerState.visualCandCode = "";
  scannerState.visualCandCount = 0;
  scannerState.detectedGtin14 = "";
  scannerState.drugLatched = false;
  scannerState.drugPreselected = false;
  hideDrugSwitchSuggestion();
  populateScannerDrugSelect("");
  const badge = document.getElementById("ocrDrugMatchBadge");
  if (badge) {
    badge.className = "status-badge badge-gray";
    badge.textContent = "Auto-detecting...";
  }
  document.getElementById("scannerTargetDrugLabel").textContent =
    `Label #${scannerState.targetSlotIdx + 1} — Step 1/2: Aim at drug box to identify item`;
  updateLatchUI();
}

function resetLotExpLatches() {
  scannerState.ocrLotCand = "";
  scannerState.ocrLotCount = 0;
  scannerState.ocrExpCand = "";
  scannerState.ocrExpCount = 0;
  scannerState.lotLatched = false;
  scannerState.expLatched = false;
  document.getElementById("ocrLotResultInput").value = "";
  document.getElementById("ocrExpResultInput").value = "";
  document.getElementById("ocrRawTextArea").value = "";
  document.getElementById("ocrConfidenceBadge").className = "status-badge badge-gray";
  document.getElementById("ocrConfidenceBadge").textContent = "Waiting for LOT & EXP flap...";
  document.getElementById("ocrLayoutBadge").style.display = "none";
  document.getElementById("ocrMfgNoticeBadge").style.display = "none";
  document.getElementById("ocrSnNoticeBadge").style.display = "none";
  const lotAltsWrap = document.getElementById("ocrLotAltsWrap");
  if (lotAltsWrap) {
    lotAltsWrap.style.display = "none";
    lotAltsWrap.innerHTML = "";
  }
  updateLatchUI();
}

function resetAutoScanLatches(keepPreselected = false) {
  const slot = coverPages[scannerState.targetSlotIdx];
  const hasPre = keepPreselected && slot && slot.itemCode;

  scannerState.visualCandCode = "";
  scannerState.visualCandCount = 0;
  scannerState.detectedGtin14 = "";
  hideDrugSwitchSuggestion();
  updateEngineBadge(paddleOcrEngine.isAvailable() ? "paddle" : "tesseract");

  if (hasPre) {
    scannerState.drugLatched = true;
    scannerState.drugPreselected = true;
    populateScannerDrugSelect(slot.itemCode);
    const badge = document.getElementById("ocrDrugMatchBadge");
    if (badge) {
      badge.className = "status-badge badge-blue";
      badge.textContent = "Pre-selected";
    }
  } else {
    scannerState.drugLatched = false;
    scannerState.drugPreselected = false;
    populateScannerDrugSelect("");
    const badge = document.getElementById("ocrDrugMatchBadge");
    if (badge) {
      badge.className = "status-badge badge-gray";
      badge.textContent = "Auto-detecting...";
    }
  }

  resetLotExpLatches();
}

function identifyDrugFromSignals({ canvas, barcodeRes = null, rawOcrText = "", requireVisualConsensus = false }) {
  const eligible = getEligibleMiniboxItems();
  const eligibleCodesSet = new Set(eligible.map((i) => i.itemCode));

  // Signal 1: Barcode GTIN or Code128 exact match
  if (barcodeRes) {
    const candidates = [
      barcodeRes.gtin14Found,
      barcodeRes.gs1Parsed?.gtinFound,
      ...(barcodeRes.rawTexts || [])
    ].filter(Boolean);

    for (const cand of candidates) {
      const hit = matchDrugByGtin(cand, database, false);
      if (hit && hit.item && eligibleCodesSet.has(hit.item.itemCode)) {
        return {
          itemCode: hit.item.itemCode,
          sourceLabel: "Barcode GTIN",
          badgeClass: "badge-green",
          gtin14: barcodeRes.gtin14Found || barcodeRes.gs1Parsed?.gtinFound || ""
        };
      }
    }
  }

  // Signal 2: Visual Reference Photos (up to 10 saved per item)
  if (canvas && RefImageStore.getTotalPhotoCount() > 0) {
    const framePair = extractCanvasDescriptorPair(canvas);
    const visHit = matchVisualDescriptorAgainstIndex(framePair, RefImageStore.getRefIndex(), eligibleCodesSet);
    if (visHit) {
      if (requireVisualConsensus) {
        if (scannerState.visualCandCode === visHit.itemCode) {
          scannerState.visualCandCount++;
        } else {
          scannerState.visualCandCode = visHit.itemCode;
          scannerState.visualCandCount = 1;
        }
        if (visHit.score >= 0.89 || scannerState.visualCandCount >= 2) {
          return {
            itemCode: visHit.itemCode,
            sourceLabel: `Ref Photo (${Math.round(visHit.score * 100)}%)`,
            badgeClass: "badge-green",
            gtin14: ""
          };
        }
      } else {
        return {
          itemCode: visHit.itemCode,
          sourceLabel: `Ref Photo (${Math.round(visHit.score * 100)}%)`,
          badgeClass: "badge-green",
          gtin14: ""
        };
      }
    } else if (requireVisualConsensus) {
      scannerState.visualCandCount = 0;
    }
  }

  // Signal 3: OCR Drug Name / Brand / Strength match
  if (rawOcrText && rawOcrText.trim()) {
    const textHit = matchDrugFromOcrText(rawOcrText, eligible);
    if (textHit && textHit.item) {
      return {
        itemCode: textHit.item.itemCode,
        sourceLabel: "Box Text OCR",
        badgeClass: "badge-blue",
        gtin14: ""
      };
    }
  }

  return null;
}

function displayParsedOcrResult(parsed) {
  const confBadge = document.getElementById("ocrConfidenceBadge");
  const layoutBadge = document.getElementById("ocrLayoutBadge");
  const mfgBadge = document.getElementById("ocrMfgNoticeBadge");
  const snBadge = document.getElementById("ocrSnNoticeBadge");
  const lotInput = document.getElementById("ocrLotResultInput");
  const lotAltsWrap = document.getElementById("ocrLotAltsWrap");
  const expInput = document.getElementById("ocrExpResultInput");
  const rawArea = document.getElementById("ocrRawTextArea");

  lotInput.value = parsed.lot || "";
  expInput.value = parsed.expiryDisplay || "";
  rawArea.value = parsed.rawText || "";
  scannerState.lotLatched = Boolean(parsed.lot);
  scannerState.expLatched = Boolean(parsed.expiryDisplay);

  if (parsed.confidence === "HIGH") {
    confBadge.className = "status-badge badge-green";
    confBadge.textContent = "Detected Lot & Expiry";
  } else if (parsed.confidence === "MEDIUM") {
    confBadge.className = "status-badge badge-blue";
    confBadge.textContent = "Detected (Unlabeled Layout — Verify)";
  } else if (parsed.confidence === "PARTIAL") {
    confBadge.className = "status-badge badge-amber";
    confBadge.textContent = "Partial Match — Verify / Rotate / Re-run";
  } else {
    confBadge.className = "status-badge badge-red";
    confBadge.textContent = "No Clear Match — Try Invert / High-Contrast";
  }

  if (parsed.layoutDetected && parsed.layoutDetected !== "NONE") {
    layoutBadge.style.display = "inline-flex";
    const extra = parsed.endOfMonthApplied ? " • EOM" : "";
    layoutBadge.textContent = `${parsed.layoutDetected}${extra}`;
  } else {
    layoutBadge.style.display = "none";
  }

  if (parsed.mfgIgnored) {
    mfgBadge.style.display = "inline-flex";
    mfgBadge.textContent = `Ignored MFG: ${parsed.mfgIgnored}`;
  } else {
    mfgBadge.style.display = "none";
  }

  if (snBadge) {
    if (parsed.snIgnored) {
      snBadge.style.display = "inline-flex";
      snBadge.textContent = `Ignored S/N: ${parsed.snIgnored}`;
    } else {
      snBadge.style.display = "none";
    }
  }

  if (lotAltsWrap) {
    const alts = Array.isArray(parsed.lotAlternatives) ? parsed.lotAlternatives.filter(Boolean) : [];
    if (alts.length > 0) {
      lotAltsWrap.style.display = "flex";
      lotAltsWrap.innerHTML =
        `<span class="ocr-alts-label">Also possible:</span>` +
        alts
          .map((alt) => `<button type="button" class="ocr-alt-chip" data-alt-lot="${escapeHtml(alt)}">${escapeHtml(alt)}</button>`)
          .join("");
    } else {
      lotAltsWrap.style.display = "none";
      lotAltsWrap.innerHTML = "";
    }
  }
  updateLatchUI();
}

async function processCapturedCanvas() {
  if (!scannerState.capturedCanvas || scannerState.isBusy) return;
  scannerState.isBusy = true;

  const workingCanvas =
    scannerState.rotationDeg === 0
      ? scannerState.capturedCanvas
      : cropAndRotateCanvas(scannerState.capturedCanvas, null, scannerState.rotationDeg);

  // Show working preview
  const prevCanvas = document.getElementById("capturedPreviewCanvas");
  prevCanvas.width = workingCanvas.width;
  prevCanvas.height = workingCanvas.height;
  prevCanvas.getContext("2d").drawImage(workingCanvas, 0, 0);

  const langs = document.getElementById("ocrLangSelect").value || "eng";
  setScannerProgress(true, "Scanning barcodes, ref photos & offline OCR...", 0.05);

  try {
    const barcodeRes = await scanBarcodesFast(workingCanvas, { tryInvert: true });
    if (barcodeRes.gtin14Found) {
      scannerState.detectedGtin14 = barcodeRes.gtin14Found;
    }

    const { parsed, processedCanvas, engineUsed } = await runSmartPharmaOcr(workingCanvas, {
      langs,
      preprocessMode: scannerState.preprocessMode,
      onStatus: (msg, pct) => setScannerProgress(true, msg, pct)
    });

    updateEngineBadge(engineUsed);

    // Draw final processed canvas so user sees what OCR read
    prevCanvas.width = processedCanvas.width;
    prevCanvas.height = processedCanvas.height;
    prevCanvas.getContext("2d").drawImage(processedCanvas, 0, 0);

    displayParsedOcrResult(parsed);

    const idHit = identifyDrugFromSignals({
      canvas: workingCanvas,
      barcodeRes,
      rawOcrText: parsed.rawText || "",
      requireVisualConsensus: false
    });
    if (idHit) {
      if (idHit.gtin14) scannerState.detectedGtin14 = idHit.gtin14;
      latchDrugItem(idHit.itemCode, idHit.sourceLabel, idHit.badgeClass, true);
    }
  } catch (err) {
    console.error("OCR error:", err);
    showToast("OCR Error: " + (err.message || String(err)));
  } finally {
    setScannerProgress(false);
    scannerState.isBusy = false;
  }
}

async function runLiveOcrTickAsync(roiCanvas, token) {
  if (scannerState.ocrTickBusy || token !== scannerState.sessionToken) return;
  scannerState.ocrTickBusy = true;
  try {
    const langs = document.getElementById("ocrLangSelect").value || "eng";
    // Phase 2 only needs full Lot/Exp flap parsing; Phase 1 only identifies the Drug Box
    const isPhase1 = !scannerState.drugLatched;
    const needLotVerify = !isPhase1 && gs1FieldsEnabled && !scannerState.lotLatched;
    const { parsed, rawText, engineUsed } = await runFastLiveOcrTick(roiCanvas, { langs, needLotVerify });
    if (token !== scannerState.sessionToken || !scannerState.liveLoopActive || scannerState.capturedCanvas) {
      return;
    }

    if (engineUsed) updateEngineBadge(engineUsed);
    if (rawText) {
      const rawArea = document.getElementById("ocrRawTextArea");
      if (rawArea) rawArea.value = rawText;
    }

    // PHASE 1: Identify Drug Item ONLY (never latch front-of-box text as Lot!)
    if (isPhase1) {
      const idHit = identifyDrugFromSignals({
        canvas: null,
        barcodeRes: null,
        rawOcrText: rawText || parsed.rawText || "",
        requireVisualConsensus: false
      });
      if (idHit) {
        latchDrugItem(idHit.itemCode, idHit.sourceLabel, idHit.badgeClass, true);
      }
      return;
    }

    // PHASE 2: Paired Co-Capture of Batch/Lot & Expiry from LOT/EXP flap
    if (gs1FieldsEnabled && parsed) {
      const lotInput = document.getElementById("ocrLotResultInput");
      const confBadge = document.getElementById("ocrConfidenceBadge");
      const layoutBadge = document.getElementById("ocrLayoutBadge");
      const mfgBadge = document.getElementById("ocrMfgNoticeBadge");
      const snBadge = document.getElementById("ocrSnNoticeBadge");

      if (layoutBadge && parsed.layoutDetected && parsed.layoutDetected !== "NONE") {
        layoutBadge.style.display = "inline-flex";
        layoutBadge.textContent = parsed.layoutDetected;
      }
      if (mfgBadge && parsed.mfgIgnored) {
        mfgBadge.style.display = "inline-flex";
        mfgBadge.textContent = `Ignored MFG: ${parsed.mfgIgnored}`;
      }
      if (snBadge && parsed.snIgnored) {
        snBadge.style.display = "inline-flex";
        snBadge.textContent = `Ignored S/N: ${parsed.snIgnored}`;
      }

      const hasLot = Boolean(parsed.lot);
      const hasExp = Boolean(parsed.expiryDisplay);

      // Co-capture rule: whenever Expiry IS recognized on a flap frame, update/capture Lot together with Expiry!
      if (hasExp) {
        if (hasLot) {
          // Force-sync Lot from the exact same flap frame that confirmed Expiry (prevents stale front-box lot)
          const pairKey = `${parsed.lot}|${parsed.expiryDisplay}`;
          const isExplicitFlap = parsed.layoutDetected !== "UNLABELED_POSITIONAL";

          // Preview immediately in inputs, lock on 2 agreeing frames (or 1 if PaddleOCR explicit stacked/inline flap)
          if (lotInput && !scannerState.lotLatched) lotInput.value = parsed.lot;
          const expInput = document.getElementById("ocrExpResultInput");
          if (expInput && !scannerState.expLatched) expInput.value = parsed.expiryDisplay;

          if (scannerState.ocrLotCand === pairKey) {
            scannerState.ocrLotCount++;
          } else {
            scannerState.ocrLotCand = pairKey;
            scannerState.ocrLotCount = 1;
          }

          if ((engineUsed === "paddle" && isExplicitFlap) || scannerState.ocrLotCount >= 2) {
            scannerState.lotLatched = false;
            scannerState.expLatched = false;
            latchLotValue(parsed.lot, parsed.lotAlternatives || []);
            latchExpValue(parsed.expiryDisplay);
          } else if (confBadge) {
            confBadge.className = "status-badge badge-blue";
            confBadge.textContent = "Verifying Lot & Exp pair...";
          }
        } else {
          // Expiry seen on flap without clear Lot on same frame yet -> track Expiry consensus
          if (scannerState.ocrExpCand === parsed.expiryDisplay) scannerState.ocrExpCount++;
          else {
            scannerState.ocrExpCand = parsed.expiryDisplay;
            scannerState.ocrExpCount = 1;
          }
          if (scannerState.ocrExpCount >= 2) {
            latchExpValue(parsed.expiryDisplay);
          }
        }
      } else if (hasLot && !scannerState.lotLatched) {
        // Never lock an orphan Lot without Expiry: only display tentatively so moving to Expiry re-captures Lot cleanly!
        if (lotInput) lotInput.value = parsed.lot;
        if (confBadge) {
          confBadge.className = "status-badge badge-amber";
          confBadge.textContent = "Tentative Lot — hold to also read EXP";
        }
      }
    }
  } catch (e) {
    // Live OCR tick ignores transient frame read issues
  } finally {
    scannerState.ocrTickBusy = false;
  }
}

function stopLiveAutoScanLoop() {
  scannerState.liveLoopActive = false;
  if (scannerState.liveLoopTimer) {
    clearTimeout(scannerState.liveLoopTimer);
    scannerState.liveLoopTimer = null;
  }
  const hud = document.getElementById("liveScanHud");
  if (hud) hud.style.display = "none";
}

function startLiveAutoScanLoop() {
  stopLiveAutoScanLoop();
  scannerState.liveLoopActive = true;
  scannerState.prevLuma = null;
  const token = scannerState.sessionToken;

  const hud = document.getElementById("liveScanHud");
  if (hud) hud.style.display = "flex";
  updateLiveScanHud();

  const tick = async () => {
    if (!scannerState.liveLoopActive || token !== scannerState.sessionToken || scannerState.capturedCanvas) {
      return;
    }

    if (scannerState.autoScanEnabled && scannerState.camController?.isReady() && !scannerState.fastTickBusy) {
      scannerState.fastTickBusy = true;
      try {
        const roiCanvas = scannerState.camController.captureRoi(LIVE_AUTO_ROI, 0, 900);
        const motion = computeFrameMotionState(roiCanvas, scannerState.prevLuma);
        scannerState.prevLuma = motion.luma;

        // 1) Fast <20ms barcode scan (1D + 2D)
        const barcodeRes = await scanBarcodesFast(roiCanvas, { tryInvert: false });
        if (barcodeRes.gtin14Found) {
          scannerState.detectedGtin14 = barcodeRes.gtin14Found;
        }
        // Only apply 2D GS1 DataMatrix Lot/Exp when either Drug is latched OR the 2D barcode itself also carries (01) GTIN
        if (gs1FieldsEnabled && barcodeRes.gs1Parsed && (scannerState.drugLatched || barcodeRes.gtin14Found)) {
          scannerState.lotLatched = false;
          scannerState.expLatched = false;
          if (barcodeRes.gs1Parsed.lot) latchLotValue(barcodeRes.gs1Parsed.lot);
          if (barcodeRes.gs1Parsed.expiryDisplay) latchExpValue(barcodeRes.gs1Parsed.expiryDisplay);
          updateEngineBadge("gs1_2d");
          const layoutBadge = document.getElementById("ocrLayoutBadge");
          if (layoutBadge) {
            layoutBadge.style.display = "inline-flex";
            layoutBadge.textContent = "GS1_2D_DECODED";
          }
        }

        // 2) Fast <2ms Drug Identification (GTIN or Saved Ref Photo)
        if (!scannerState.drugLatched || scannerState.drugPreselected) {
          const idHit = identifyDrugFromSignals({
            canvas: roiCanvas,
            barcodeRes,
            rawOcrText: "",
            requireVisualConsensus: true
          });
          if (idHit) {
            if (idHit.gtin14) scannerState.detectedGtin14 = idHit.gtin14;
            latchDrugItem(idHit.itemCode, idHit.sourceLabel, idHit.badgeClass, true);
          }
        }

        // 3) Steady-frame background OCR when fields remain open
        const allDone =
          scannerState.drugLatched &&
          (!gs1FieldsEnabled || (scannerState.lotLatched && scannerState.expLatched));

        if (!allDone && !scannerState.ocrTickBusy && motion.motionScore <= 14 && motion.edgeActivity >= 6.5) {
          runLiveOcrTickAsync(roiCanvas, token);
        }
      } catch (e) {
        // Ignore single live frame error
      } finally {
        scannerState.fastTickBusy = false;
      }
    }

    if (scannerState.liveLoopActive && token === scannerState.sessionToken && !scannerState.capturedCanvas) {
      scannerState.liveLoopTimer = setTimeout(tick, 220);
    }
  };

  scannerState.liveLoopTimer = setTimeout(tick, 180);
}

function showCapturedStage(showCaptured) {
  if (showCaptured) {
    stopLiveAutoScanLoop();
  }
  document.getElementById("liveCamStage").style.display = showCaptured ? "none" : "flex";
  document.getElementById("capturedStage").style.display = showCaptured ? "flex" : "none";
  document.getElementById("liveActionBar").style.display = showCaptured ? "none" : "flex";
  document.getElementById("postCaptureBar").style.display = showCaptured ? "flex" : "none";
}

async function startLiveCameraInModal() {
  const videoEl = document.getElementById("scannerVideoEl");
  const idlePh = document.getElementById("camIdlePlaceholder");
  if (!scannerState.camController) {
    scannerState.camController = new CameraController(videoEl);
  }

  scannerState.capturedCanvas = null;
  showCapturedStage(false);
  idlePh.style.display = "flex";
  idlePh.innerHTML = `<p>Starting camera &amp; warming offline OCR...</p>`;

  try {
    const caps = await scannerState.camController.start(scannerState.facingMode);
    idlePh.style.display = "none";
    document.getElementById("liveActionBar").style.display = "flex";
    document.getElementById("switchCamBtn").style.display = "inline-flex";
    document.getElementById("torchCamBtn").style.display = caps.torch ? "inline-flex" : "none";

    const zoomWrap = document.getElementById("zoomControlWrap");
    const zoomSlider = document.getElementById("camZoomSlider");
    if (caps.zoom) {
      zoomWrap.style.display = "flex";
      zoomSlider.min = String(caps.zoom.min);
      zoomSlider.max = String(caps.zoom.max);
      zoomSlider.step = String(caps.zoom.step);
      zoomSlider.value = String(caps.zoom.min);
    } else {
      zoomWrap.style.display = "none";
    }

    startLiveAutoScanLoop();
  } catch (err) {
    stopLiveAutoScanLoop();
    idlePh.style.display = "flex";
    idlePh.innerHTML = `<p><strong>Live camera unavailable:</strong> ${escapeHtml(err.message)}<br><br>Tap <strong>Take Photo / Upload</strong> above to use your device's camera directly.</p>`;
    document.getElementById("liveActionBar").style.display = "none";
  }
}

function openScannerModalForSlot(slotIdx) {
  lastActiveSlotIdx = slotIdx;
  scannerState.sessionToken++;
  scannerState.targetSlotIdx = slotIdx;
  scannerState.capturedCanvas = null;
  scannerState.rotationDeg = 0;
  scannerState.preprocessMode = "contrast";
  scannerState.autoScanEnabled = true;

  const slot = coverPages[slotIdx];
  const item = getEligibleMiniboxItems().find((i) => i.itemCode === slot.itemCode);
  document.getElementById("scannerTargetDrugLabel").textContent = item
    ? `Label #${slotIdx + 1}: ${item.itemCode} — ${item.drugName}`
    : `Label #${slotIdx + 1} — Aim at box for instant ID${gs1FieldsEnabled ? ", Batch & Expiry" : ""}`;

  const gs1Row = document.getElementById("ocrGs1FieldsRow");
  if (gs1Row) gs1Row.style.display = gs1FieldsEnabled ? "grid" : "none";

  const applyBtn = document.getElementById("applyOcrResultBtn");
  if (applyBtn) {
    applyBtn.textContent = gs1FieldsEnabled
      ? "Apply to Label & Generate 2D Barcode"
      : "Apply Drug Item to Label";
  }

  // Pre-select drug only if user picked a drug and is specifically scanning missing Lot/Expiry
  const keepPre = Boolean(item && (!gs1FieldsEnabled || (!slot.lotBatch && !slot.expiryDate)));
  resetAutoScanLatches(keepPre);
  setScannerProgress(false);

  showCapturedStage(false);
  document.getElementById("liveActionBar").style.display = "none";
  document.getElementById("camIdlePlaceholder").style.display = "flex";
  document.getElementById("camIdlePlaceholder").innerHTML =
    `<p>Tap <strong>Live Camera</strong> for snappy auto-recognition or <strong>Take Photo / Upload</strong> (native phone autofocus).</p>`;

  document.getElementById("ocrScannerModal").classList.add("open");

  const langs = document.getElementById("ocrLangSelect").value || "eng";
  if (paddleOcrEngine.isAvailable()) {
    paddleOcrEngine.ensureReady().catch(() => {});
  } else {
    ocrEngine.ensureWorker(langs).catch(() => {});
  }

  if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
    startLiveCameraInModal();
  }
}

function closeScannerModal() {
  scannerState.sessionToken++;
  stopLiveAutoScanLoop();
  if (scannerState.camController) {
    scannerState.camController.stop();
  }
  document.getElementById("ocrScannerModal").classList.remove("open");
}

/* ==========================================================================
   6B. REFERENCE PHOTOS MODAL CONTROLLER (UP TO 10 PHOTOS PER ITEM)
   ========================================================================== */
const refModalState = {
  dbIdx: -1,
  itemCode: "",
  camController: null,
  camActive: false,
  facingMode: "environment"
};

function renderRefThumbsGrid() {
  const code = refModalState.itemCode;
  const images = RefImageStore.getImages(code);
  const grid = document.getElementById("refThumbsGrid");
  const countBadge = document.getElementById("refModalCountBadge");
  const clearBtn = document.getElementById("refClearAllBtn");
  const snapBtn = document.getElementById("refSnapBtn");

  if (countBadge) {
    countBadge.textContent = `${images.length} / ${MAX_REF_IMAGES_PER_ITEM}`;
    countBadge.className = `status-badge ${images.length >= MAX_REF_IMAGES_PER_ITEM ? "badge-amber" : images.length > 0 ? "badge-green" : "badge-gray"}`;
  }
  if (clearBtn) clearBtn.disabled = images.length === 0;
  if (snapBtn) snapBtn.disabled = images.length >= MAX_REF_IMAGES_PER_ITEM;

  if (!grid) return;
  if (images.length === 0) {
    grid.innerHTML = `<div class="ref-empty-msg">No reference photos saved yet for <strong>${escapeHtml(code)}</strong>.<br>Capture front/back/side box angles (up to ${MAX_REF_IMAGES_PER_ITEM}) so Live Camera identifies this drug automatically.</div>`;
    return;
  }

  grid.innerHTML = images
    .map(
      (img, idx) => `
      <div class="ref-thumb-card">
        <img src="${img.dataUrl}" alt="${escapeHtml(code)} ref ${idx + 1}">
        <span class="ref-thumb-idx">#${idx + 1}</span>
        <button type="button" class="ref-thumb-del" data-action="del-ref-photo" data-img-id="${escapeHtml(img.id)}" title="Delete photo">&times;</button>
      </div>`
    )
    .join("");
}

function stopRefModalCamera() {
  refModalState.camActive = false;
  if (refModalState.camController) {
    refModalState.camController.stop();
  }
  const stage = document.getElementById("refCamStage");
  const toggleBtn = document.getElementById("refToggleCamBtn");
  const switchBtn = document.getElementById("refSwitchCamBtn");
  const snapBtn = document.getElementById("refSnapBtn");
  if (stage) stage.style.display = "none";
  if (toggleBtn) toggleBtn.textContent = "Use Live Camera";
  if (switchBtn) switchBtn.style.display = "none";
  if (snapBtn) snapBtn.style.display = "none";
}

async function startRefModalCamera() {
  const videoEl = document.getElementById("refVideoEl");
  if (!refModalState.camController) {
    refModalState.camController = new CameraController(videoEl);
  }
  try {
    await refModalState.camController.start(refModalState.facingMode);
    refModalState.camActive = true;
    document.getElementById("refCamStage").style.display = "flex";
    document.getElementById("refToggleCamBtn").textContent = "Stop Camera";
    document.getElementById("refSwitchCamBtn").style.display = "inline-flex";
    document.getElementById("refSnapBtn").style.display = "inline-flex";
  } catch (err) {
    stopRefModalCamera();
    showToast("Camera unavailable: " + (err.message || String(err)));
  }
}

function openRefImagesModal(dbIdx) {
  const rec = database[dbIdx];
  if (!rec) return;
  if (!rec.itemCode) {
    showToast("Enter an Item Code before adding reference photos");
    return;
  }
  refModalState.dbIdx = dbIdx;
  refModalState.itemCode = rec.itemCode;
  document.getElementById("refModalTitle").textContent = `Reference Photos — ${rec.itemCode}`;
  document.getElementById("refModalSubtitle").textContent = `${rec.drugName}${rec.brand ? ` [${rec.brand}]` : ""} (Up to ${MAX_REF_IMAGES_PER_ITEM} photos)`;
  stopRefModalCamera();
  renderRefThumbsGrid();
  document.getElementById("refImagesModal").classList.add("open");
}

function closeRefImagesModal() {
  stopRefModalCamera();
  document.getElementById("refImagesModal").classList.remove("open");
  renderDbTable();
}

/* ==========================================================================
   7. DATABASE MANAGER (SORTING, DUPLICATES, XLSX I/O)
   ========================================================================== */
function syncCheckerToggleUI() {
  const cb = document.getElementById("checkerModeToggleCheckbox");
  const pill = document.getElementById("checkerTogglePillLabel");
  const stateTxt = document.getElementById("checkerToggleStateText");

  if (cb) cb.checked = checkerFieldsEnabled;
  if (pill) pill.classList.toggle("is-active", checkerFieldsEnabled);
  if (stateTxt) {
    stateTxt.textContent = checkerFieldsEnabled ? "ON" : "OFF";
    stateTxt.style.color = checkerFieldsEnabled ? "var(--teal-800)" : "var(--text-muted)";
  }
}

function syncGs1ToggleUI() {
  const cb = document.getElementById("gs1ModeToggleCheckbox");
  const pill = document.getElementById("gs1TogglePillLabel");
  const stateTxt = document.getElementById("gs1ToggleStateText");
  const autoFillBtn = document.getElementById("autoFillGtinBtn");
  const missingPill = document.getElementById("missingGtinFilterPill");

  if (cb) cb.checked = gs1FieldsEnabled;
  if (pill) pill.classList.toggle("is-active", gs1FieldsEnabled);
  if (stateTxt) {
    stateTxt.textContent = gs1FieldsEnabled ? "ON" : "OFF";
    stateTxt.style.color = gs1FieldsEnabled ? "var(--teal-800)" : "var(--text-muted)";
  }
  if (autoFillBtn) autoFillBtn.style.display = gs1FieldsEnabled ? "inline-flex" : "none";
  if (missingPill) missingPill.style.display = gs1FieldsEnabled ? "inline-flex" : "none";

  document.querySelectorAll(".gs1-db-col").forEach((el) => {
    el.style.display = gs1FieldsEnabled ? "" : "none";
  });

  if (!gs1FieldsEnabled && activeDbFilter === "MISSING_GTIN") {
    activeDbFilter = "ALL";
  }
}

function analyzeDuplicates() {
  const codeCounts = new Map();
  const nameCounts = new Map();
  const binCounts = new Map();
  const bulkCounts = new Map();
  const gtinCounts = new Map();

  const norm = (v) => String(v || "").trim().toUpperCase();
  const skipSpecial = (v) => !v || v === "-" || v === "X";

  database.forEach((item) => {
    const code = norm(item.itemCode);
    if (!skipSpecial(code)) codeCounts.set(code, (codeCounts.get(code) || 0) + 1);
    const dname = norm(item.drugName);
    if (!skipSpecial(dname)) nameCounts.set(dname, (nameCounts.get(dname) || 0) + 1);
    const bin = norm(item.binNo);
    if (!skipSpecial(bin)) binCounts.set(bin, (binCounts.get(bin) || 0) + 1);
    const bulk = norm(item.bulkLoc);
    if (!skipSpecial(bulk)) bulkCounts.set(bulk, (bulkCounts.get(bulk) || 0) + 1);
    if (gs1FieldsEnabled) {
      const g14 = normalizeGtin14(item.gtin13);
      if (g14) gtinCounts.set(g14, (gtinCounts.get(g14) || 0) + 1);
    }
  });

  const dupRowIndices = new Set();
  const dupSummary = new Set();

  database.forEach((item, idx) => {
    const code = norm(item.itemCode);
    const dname = norm(item.drugName);
    const bin = norm(item.binNo);
    const bulk = norm(item.bulkLoc);
    const g14 = gs1FieldsEnabled ? normalizeGtin14(item.gtin13) : "";

    let hasDup = false;
    if (!skipSpecial(code) && codeCounts.get(code) > 1) { hasDup = true; dupSummary.add(`Item ${code}`); }
    if (!skipSpecial(dname) && nameCounts.get(dname) > 1) { hasDup = true; dupSummary.add(`Drug "${dname}"`); }
    if (!skipSpecial(bin) && binCounts.get(bin) > 1) { hasDup = true; dupSummary.add(`Bin ${bin}`); }
    if (!skipSpecial(bulk) && bulkCounts.get(bulk) > 1) { hasDup = true; dupSummary.add(`Bulk ${bulk}`); }
    if (g14 && gtinCounts.get(g14) > 1) { hasDup = true; dupSummary.add(`GTIN ${g14}`); }

    if (hasDup) dupRowIndices.add(idx);
  });

  return { codeCounts, nameCounts, binCounts, bulkCounts, gtinCounts, dupRowIndices, dupLabels: Array.from(dupSummary) };
}

function updateSortArrowsUI() {
  const keys = [
    "box", "binNo", "bulkLoc", "itemCode", "drugName", "brand",
    "packSize", "maxFilling", "scanCode", "manualPickStation", "widthMm",
    "lengthMm", "heightMm", "track", "miniboxItem", "gtin13", "gtinType"
  ];
  keys.forEach((k) => {
    const el = document.getElementById(`sortInd_${k}`);
    if (!el) return;
    if (sortConfig.key === k && sortConfig.direction === "asc") {
      el.innerHTML = "&#9650;";
      el.classList.add("active");
    } else if (sortConfig.key === k && sortConfig.direction === "desc") {
      el.innerHTML = "&#9660;";
      el.classList.add("active");
    } else {
      el.innerHTML = "&#8693;";
      el.classList.remove("active");
    }
  });
}

function compareDbRecords(a, b, key, dir) {
  const mult = dir === "asc" ? 1 : -1;

  if (["packSize", "maxFilling", "manualPickStation", "widthMm", "lengthMm", "heightMm"].includes(key)) {
    const na = parseFloat(a[key]);
    const nb = parseFloat(b[key]);
    const va = !isNaN(na);
    const vb = !isNaN(nb);
    if (!va && !vb) return 0;
    if (!va) return 1;
    if (!vb) return -1;
    return (na - nb) * mult;
  }

  if (key === "track") {
    const ta = calculateTrackFromWidth(a.widthMm);
    const tb = calculateTrackFromWidth(b.widthMm);
    if (!ta && !tb) return 0;
    if (!ta) return 1;
    if (!tb) return -1;
    return (parseInt(ta, 10) - parseInt(tb, 10)) * mult;
  }

  if (key === "gtinType") {
    return classifyGtin(a.gtin13).label.localeCompare(classifyGtin(b.gtin13).label, undefined, { sensitivity: "base" }) * mult;
  }

  const sa = key === "miniboxItem" ? (isMiniboxYes(a) ? "Yes" : "No") : String(a[key] || "").trim();
  const sb = key === "miniboxItem" ? (isMiniboxYes(b) ? "Yes" : "No") : String(b[key] || "").trim();
  if (!sa && !sb) return 0;
  if (!sa) return 1;
  if (!sb) return -1;
  return sa.localeCompare(sb, undefined, { numeric: true, sensitivity: "base" }) * mult;
}

function renderDbTable() {
  if (!isDbUnlocked) return;
  syncGs1ToggleUI();
  updateSortArrowsUI();

  const dupInfo = analyzeDuplicates();
  const totalCount = database.length;
  const dupCount = dupInfo.dupRowIndices.size;
  const missingGtinCount = database.filter((i) => !sanitizeDigitsOnly(i.gtin13)).length;
  const nonMiniboxTotal = database.filter((i) => !isMiniboxYes(i)).length;

  const allPill = document.querySelector('#dbFilterPills [data-filter="ALL"]');
  const dupPill = document.querySelector('#dbFilterPills [data-filter="DUPLICATES"]');
  const missingPill = document.getElementById("missingGtinFilterPill");
  if (allPill) allPill.textContent = `All (${totalCount})`;
  if (dupPill) dupPill.textContent = `Duplicates (${dupCount})`;
  if (missingPill) missingPill.textContent = `Missing GTIN (${missingGtinCount})`;

  document.querySelectorAll("#dbFilterPills .filter-pill").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.filter === activeDbFilter);
  });

  const nonMiniboxBadge = document.getElementById("nonMiniboxCountBadge");
  nonMiniboxBadge.textContent =
    nonMiniboxTotal > 0 ? (showNonMiniboxItems ? `(${nonMiniboxTotal} shown)` : `(${nonMiniboxTotal} hidden)`) : "";

  const banner = document.getElementById("dupWarningBanner");
  if (dupCount > 0) {
    document.getElementById("dupWarningText").textContent =
      `Duplicate warning (${dupCount} row${dupCount === 1 ? "" : "s"}): ${dupInfo.dupLabels.slice(0, 5).join(", ")}${dupInfo.dupLabels.length > 5 ? "..." : ""}`;
    banner.classList.add("visible");
  } else {
    banner.classList.remove("visible");
  }

  const searchQ = (document.getElementById("dbSearchInput").value || "").trim().toUpperCase();
  const norm = (v) => String(v || "").trim().toUpperCase();

  let rows = database
    .map((item, origIdx) => ({ item, origIdx }))
    .filter(({ item, origIdx }) => {
      if (!showNonMiniboxItems && !isMiniboxYes(item)) return false;
      if (activeDbFilter === "BOX_A" && norm(item.box) !== "A") return false;
      if (activeDbFilter === "BOX_B" && norm(item.box) !== "B") return false;
      if (activeDbFilter === "MISSING_GTIN" && sanitizeDigitsOnly(item.gtin13) !== "") return false;
      if (activeDbFilter === "DUPLICATES" && !dupInfo.dupRowIndices.has(origIdx)) return false;

      if (searchQ) {
        const trackStr = calculateTrackFromWidth(item.widthMm);
        const gtinStr = gs1FieldsEnabled ? item.gtin13 : "";
        const hay = `${item.box} ${item.binNo} ${item.bulkLoc} ${item.itemCode} ${item.drugName} ${item.brand} ${item.scanCode} ${item.manualPickStation} ${trackStr} ${gtinStr}`.toUpperCase();
        if (!hay.includes(searchQ)) return false;
      }
      return true;
    });

  if (sortConfig.key && sortConfig.direction) {
    rows = [...rows].sort((a, b) => compareDbRecords(a.item, b.item, sortConfig.key, sortConfig.direction));
  }

  const tbody = document.getElementById("dbTableBody");
  tbody.innerHTML = "";

  rows.forEach(({ item, origIdx }) => {
    const trackVal = calculateTrackFromWidth(item.widthMm);
    const miniboxYes = isMiniboxYes(item);

    const isDupCode = norm(item.itemCode) && dupInfo.codeCounts.get(norm(item.itemCode)) > 1;
    const isDupName = norm(item.drugName) && dupInfo.nameCounts.get(norm(item.drugName)) > 1;
    const isDupBin = norm(item.binNo) && norm(item.binNo) !== "X" && dupInfo.binCounts.get(norm(item.binNo)) > 1;
    const isDupBulk = norm(item.bulkLoc) && norm(item.bulkLoc) !== "X" && dupInfo.bulkCounts.get(norm(item.bulkLoc)) > 1;
    const g14 = gs1FieldsEnabled ? normalizeGtin14(item.gtin13) : "";
    const isDupGtin = Boolean(g14 && dupInfo.gtinCounts.get(g14) > 1);

    const boxUpper = norm(item.box);
    const boxTdClass = boxUpper === "A" ? "box-cell-a" : boxUpper === "B" ? "box-cell-b" : "";
    const boxInputClass = boxUpper === "A" ? "box-val-a" : boxUpper === "B" ? "box-val-b" : "";

    let gs1ColsHtml = "";
    if (gs1FieldsEnabled) {
      const gInfo = classifyGtin(item.gtin13);
      const hasGtinText = sanitizeDigitsOnly(item.gtin13).length > 0;
      gs1ColsHtml = `
        <td>
          <div class="gtin-cell-flex">
            <input type="text" inputmode="numeric" maxlength="14" class="cell-input mono ${isDupGtin ? "cell-duplicate" : ""}"
              style="min-width:142px;" placeholder="12-14 digits..."
              data-idx="${origIdx}" data-field="gtin13" value="${escapeHtml(item.gtin13)}">
            <button type="button" class="btn btn-sm" data-action="gen-gtin" data-idx="${origIdx}"
              ${hasGtinText ? "disabled" : ""}>Generate</button>
          </div>
        </td>
        <td>
          <span id="dbGtinType_${origIdx}" class="status-badge ${gInfo.badgeClass}">${escapeHtml(gInfo.label)}</span>
        </td>`;
    }

    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td class="${boxTdClass}"><input type="text" class="cell-input ${boxInputClass}" data-idx="${origIdx}" data-field="box" value="${escapeHtml(item.box)}"></td>
      <td><input type="text" class="cell-input mono ${isDupBin ? "cell-duplicate" : ""}" data-idx="${origIdx}" data-field="binNo" value="${escapeHtml(item.binNo)}"></td>
      <td><input type="text" class="cell-input mono ${isDupBulk ? "cell-duplicate" : ""}" data-idx="${origIdx}" data-field="bulkLoc" value="${escapeHtml(item.bulkLoc)}"></td>
      <td><input type="text" class="cell-input mono ${isDupCode ? "cell-duplicate" : ""}" data-idx="${origIdx}" data-field="itemCode" value="${escapeHtml(item.itemCode)}"></td>
      <td><input type="text" class="cell-input ${isDupName ? "cell-duplicate" : ""}" style="min-width:310px;" data-idx="${origIdx}" data-field="drugName" value="${escapeHtml(item.drugName)}"></td>
      <td><input type="text" class="cell-input" data-idx="${origIdx}" data-field="brand" value="${escapeHtml(item.brand)}"></td>
      <td><input type="text" class="cell-input num" data-idx="${origIdx}" data-field="packSize" value="${escapeHtml(item.packSize)}"></td>
      <td><input type="text" class="cell-input num" data-idx="${origIdx}" data-field="maxFilling" value="${escapeHtml(item.maxFilling)}"></td>
      <td><input type="text" class="cell-input center-mono" placeholder="1D / 2D" data-idx="${origIdx}" data-field="scanCode" value="${escapeHtml(item.scanCode)}"></td>
      <td><input type="text" inputmode="numeric" class="cell-input num" placeholder="—" data-idx="${origIdx}" data-field="manualPickStation" value="${escapeHtml(item.manualPickStation)}"></td>
      <td><input type="text" inputmode="decimal" class="cell-input num" placeholder="W" data-idx="${origIdx}" data-field="widthMm" value="${escapeHtml(item.widthMm)}"></td>
      <td><input type="text" inputmode="decimal" class="cell-input num" placeholder="L" data-idx="${origIdx}" data-field="lengthMm" value="${escapeHtml(item.lengthMm)}"></td>
      <td><input type="text" inputmode="decimal" class="cell-input num" placeholder="H" data-idx="${origIdx}" data-field="heightMm" value="${escapeHtml(item.heightMm)}"></td>
      <td style="text-align:center;">
        <span id="dbTrack_${origIdx}" class="track-badge ${trackVal ? "" : "is-empty"}">${trackVal || "—"}</span>
      </td>
      <td>
        <select class="minibox-select ${miniboxYes ? "is-yes" : "is-no"}" data-idx="${origIdx}" data-field="miniboxItem">
          <option value="Yes"${miniboxYes ? " selected" : ""}>Yes</option>
          <option value="No"${!miniboxYes ? " selected" : ""}>No</option>
        </select>
      </td>
      ${gs1ColsHtml}
      <td style="text-align:center; white-space:nowrap;">
        <button type="button" class="btn btn-sm ref-photo-btn ${RefImageStore.getCount(item.itemCode) > 0 ? "has-photos" : ""}" data-action="manage-ref-photos" data-idx="${origIdx}" title="Manage reference box photos">
          Photos ${RefImageStore.getCount(item.itemCode)}/${MAX_REF_IMAGES_PER_ITEM}
        </button>
      </td>
      <td style="text-align:center; white-space:nowrap;">
        <div style="display:inline-flex; align-items:center; gap:5px;">
          <button type="button" class="btn btn-primary btn-sm" data-action="use-row" data-idx="${origIdx}" ${miniboxYes ? "" : "disabled"}>Use</button>
          <button type="button" class="btn btn-danger btn-sm" data-action="delete-row" data-idx="${origIdx}" title="Delete row">&times;</button>
        </div>
      </td>
    `;
    tbody.appendChild(tr);
  });
}

/* ==========================================================================
   8. EXCEL (.XLSX) & PASTE IMPORT/EXPORT
   ========================================================================== */
const EXCEL_HEADERS_BASE = [
  "Box", "Bin No.", "Bulk Store Location", "Item Code", "Drug Name",
  "Manufacturer/Brand Name", "Pack Size", "Max per filling", "Scan Code",
  "Manual Pick Station", "Width (mm)", "Length (mm)", "Height (mm)", "Track", "Minibox Item"
];

function exportDatabaseToXlsx() {
  const headers = gs1FieldsEnabled ? [...EXCEL_HEADERS_BASE, "GTIN-13 / UPC-A", "Type"] : [...EXCEL_HEADERS_BASE];

  const rows2D = database.map((item) => {
    const baseRow = [
      item.box, item.binNo, item.bulkLoc, item.itemCode, item.drugName,
      item.brand, item.packSize, item.maxFilling, item.scanCode,
      item.manualPickStation, item.widthMm, item.lengthMm, item.heightMm,
      calculateTrackFromWidth(item.widthMm), isMiniboxYes(item) ? "Yes" : "No"
    ];
    if (gs1FieldsEnabled) {
      baseRow.push(item.gtin13 || "", classifyGtin(item.gtin13).label);
    }
    return baseRow;
  });

  const blob = ExcelXlsxCodec.buildXlsxBlob(headers, rows2D);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `Pharmacy_Minibox_Database_${new Date().toISOString().slice(0, 10)}.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast(`Exported ${database.length} records to Excel (.xlsx)`);
}

function map2DRowsToDatabaseRecords(rows2D) {
  const imported = [];
  rows2D.forEach((cols, rowIdx) => {
    if (!cols || cols.length < 4) return;
    const col0 = String(cols[0] || "").trim().toUpperCase();
    const col3 = String(cols[3] || "").trim().toUpperCase();
    if (rowIdx === 0 && (col0 === "BOX" || col3 === "ITEM CODE")) return;
    if (!col3) return;

    const col5IsNumeric = /^\d+(\.\d+)?$/.test(String(cols[5] || "").trim());
    const col7Upper = String(cols[7] || "").trim().toUpperCase();
    const hasLegacyScan = col7Upper === "1D" || col7Upper === "2D";
    const col8Upper = String(cols[8] || "").trim().toUpperCase();
    const hasNewScanCol = col8Upper === "1D" || col8Upper === "2D" || (cols.length >= 15 && !/^\d+$/.test(col8Upper));

    if (cols.length >= 15 && !col5IsNumeric && hasNewScanCol) {
      imported.push(normalizeRecord({
        box: cols[0], binNo: cols[1], bulkLoc: cols[2], itemCode: cols[3], drugName: cols[4],
        brand: cols[5], packSize: cols[6], maxFilling: cols[7], scanCode: cols[8],
        manualPickStation: cols[9], widthMm: cols[10], lengthMm: cols[11], heightMm: cols[12],
        miniboxItem: cols[14], gtin13: cols[15] || ""
      }));
    } else if (cols.length >= 14 && !col5IsNumeric) {
      imported.push(normalizeRecord({
        box: cols[0], binNo: cols[1], bulkLoc: cols[2], itemCode: cols[3], drugName: cols[4],
        brand: cols[5], packSize: cols[6], maxFilling: cols[7], scanCode: "",
        manualPickStation: cols[8], widthMm: cols[9], lengthMm: cols[10], heightMm: cols[11],
        miniboxItem: cols[13], gtin13: cols[14] || ""
      }));
    } else if (col5IsNumeric) {
      imported.push(normalizeRecord({
        box: cols[0], binNo: cols[1], bulkLoc: cols[2], itemCode: cols[3], drugName: cols[4],
        packSize: cols[5], brand: cols[6], scanCode: hasLegacyScan ? cols[7] : "",
        maxFilling: hasLegacyScan ? cols[8] : cols[7], gtin13: cols[9] || ""
      }));
    } else {
      imported.push(normalizeRecord({
        box: cols[0], binNo: cols[1], bulkLoc: cols[2], itemCode: cols[3], drugName: cols[4],
        brand: cols[5], packSize: cols[6], maxFilling: cols[7], scanCode: cols[8] || "", gtin13: cols[9] || ""
      }));
    }
  });
  return imported;
}

function applyImportedRecords(records, mode) {
  if (!records || records.length === 0) {
    showToast("No valid medication records found to import");
    return;
  }
  if (mode === "REPLACE") {
    database = records;
    saveDatabase();
    renderDbTable();
    showToast(`Replaced database with ${records.length} imported record${records.length === 1 ? "" : "s"}`);
  } else {
    let updatedCount = 0;
    let addedCount = 0;
    records.forEach((rec) => {
      const existingIdx = database.findIndex((d) => d.itemCode === rec.itemCode);
      if (existingIdx !== -1) {
        database[existingIdx] = rec;
        updatedCount++;
      } else {
        database.push(rec);
        addedCount++;
      }
    });
    saveDatabase();
    renderDbTable();
    showToast(`Merged Excel data: ${updatedCount} updated, ${addedCount} added`);
  }
}

/* ==========================================================================
   9. INITIALIZATION & EVENT WIRING
   ========================================================================== */
function registerOfflineServiceWorker() {
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.protocol === "http:")) {
    const hadController = Boolean(navigator.serviceWorker.controller);
    let swReloaded = false;

    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (hadController && !swReloaded) {
        swReloaded = true;
        window.location.reload();
      }
    });

    navigator.serviceWorker
      .register("./sw.js")
      .then(() => {
        const badge = document.getElementById("offlineReadyBadge");
        if (badge) badge.textContent = "Offline PWA Cached (v6)";
      })
      .catch((err) => console.warn("Service worker registration skipped:", err));
  }
}

window.addEventListener("beforeprint", () => {
  const tsNow = formatPrintTimestamp(new Date());
  document.querySelectorAll(".lb-print-ts, .cp-print-timestamp").forEach((el) => {
    el.textContent = tsNow;
  });
});

window.addEventListener("DOMContentLoaded", () => {
  detectAndApplyDeviceLayout();
  window.addEventListener("resize", detectAndApplyDeviceLayout);
  window.addEventListener("orientationchange", () => setTimeout(detectAndApplyDeviceLayout, 120));

  loadDatabase();
  loadPrefs();
  updateLockIconUI();
  renderGeneratorWorkspace();
  registerOfflineServiceWorker();

  RefImageStore.init().then(() => {
    if (isDbUnlocked) renderDbTable();
  });

  // Header & Toolbar Actions
  document.getElementById("tabBtnGenerator").addEventListener("click", () => switchView("GENERATOR"));
  document.getElementById("tabBtnDatabase").addEventListener("click", () => {
    if (isDbUnlocked) switchView("DATABASE");
    else openPasswordModal();
  });

  document.getElementById("headerPrintBtn").addEventListener("click", triggerPrint);
  document.getElementById("toolbarPrintBtn").addEventListener("click", triggerPrint);
  document.getElementById("downloadZplBtn").addEventListener("click", () => exportLabelsToZpl(false));
  document.getElementById("copyZplBtn").addEventListener("click", () => exportLabelsToZpl(true));

  document.getElementById("mobileQuickScanBtn")?.addEventListener("click", () => {
    const emptyIdx = coverPages.findIndex((s) => !s.itemCode || (gs1FieldsEnabled && (!s.lotBatch || !s.expiryDate)));
    const targetIdx = emptyIdx !== -1 ? emptyIdx : Math.min(lastActiveSlotIdx, Math.max(0, coverPages.length - 1));
    openScannerModalForSlot(targetIdx);
  });
  document.getElementById("mobileQuickZplBtn")?.addEventListener("click", () => exportLabelsToZpl(false));
  document.getElementById("mobileQuickPrintBtn")?.addEventListener("click", triggerPrint);

  // Print Mode Toggle (Thermal Label vs A4 2-Up Cover Page)
  const setPrintMode = (mode) => {
    labelPrefs.printMode = mode === "a4" ? "a4" : "thermal";
    saveLabelPrefs();
    applyLabelSizePrefsToDOM();
    renderPreviewSheets();
  };
  document.getElementById("modeBtnThermal").addEventListener("click", () => setPrintMode("thermal"));
  document.getElementById("modeBtnA4").addEventListener("click", () => setPrintMode("a4"));

  // Global Print Settings
  document.getElementById("barcodeFormatSelect").addEventListener("change", (e) => {
    labelPrefs.barcodeFormat = e.target.value;
    saveLabelPrefs();
    renderPreviewSheets();
  });

  document.getElementById("labelPresetSelect").addEventListener("change", (e) => {
    const val = e.target.value;
    labelPrefs.preset = val;
    if (val === "76.2x50.8") { labelPrefs.widthMm = 76.2; labelPrefs.heightMm = 50.8; }
    else if (val === "100x80") { labelPrefs.widthMm = 100; labelPrefs.heightMm = 80; }
    else if (val === "102x76") { labelPrefs.widthMm = 102; labelPrefs.heightMm = 76; }
    saveLabelPrefs();
    applyLabelSizePrefsToDOM();
    renderPreviewSheets();
  });

  document.getElementById("customWidthInput").addEventListener("input", (e) => {
    labelPrefs.widthMm = Math.max(50, Math.min(150, Number(e.target.value) || 76.2));
    saveLabelPrefs();
    applyLabelSizePrefsToDOM();
    renderPreviewSheets();
  });

  document.getElementById("customHeightInput").addEventListener("input", (e) => {
    labelPrefs.heightMm = Math.max(40, Math.min(150, Number(e.target.value) || 50.8));
    saveLabelPrefs();
    applyLabelSizePrefsToDOM();
    renderPreviewSheets();
  });

  // Password Forms
  document.getElementById("modalPasswordForm").addEventListener("submit", (e) => {
    e.preventDefault();
    attemptUnlock(document.getElementById("modalPasswordInput").value, document.getElementById("modalPasswordError"));
  });
  document.getElementById("cancelPasswordModalBtn").addEventListener("click", closePasswordModal);
  document.getElementById("unlockInlineForm").addEventListener("submit", (e) => {
    e.preventDefault();
    attemptUnlock(document.getElementById("inlinePasswordInput").value, document.getElementById("inlinePasswordError"));
  });
  document.getElementById("lockDbBtn").addEventListener("click", lockDatabase);

  // Add / Reset Label Slots
  document.getElementById("addCoverPageBtn").addEventListener("click", () => {
    coverPages.push({ id: nextCoverId++, itemCode: "", searchQuery: "", lotBatch: "", expiryDate: "", tempGtin: "", acOpen: false, acIndex: -1 });
    renderGeneratorWorkspace();
  });

  document.getElementById("resetCoverPagesBtn").addEventListener("click", () => {
    coverPages = [{ id: 1, itemCode: "", searchQuery: "", lotBatch: "", expiryDate: "", tempGtin: "", acOpen: false, acIndex: -1 }];
    nextCoverId = 2;
    renderGeneratorWorkspace();
    showToast("Reset to 1 blank label");
  });

  // Delegated Label Sidebar Events
  const panelsList = document.getElementById("dynamicPanelsList");

  panelsList.addEventListener("focusin", (e) => {
    const target = e.target;
    if (target.dataset.action === "search-drug") {
      const idx = parseInt(target.dataset.slot, 10);
      if (!isNaN(idx) && coverPages[idx]) {
        coverPages.forEach((s, i) => { s.acOpen = i === idx; });
        const card = target.closest(".cover-input-card");
        const dd = card.querySelector('[data-role="ac-dropdown"]');
        if (dd) {
          dd.innerHTML = buildAutocompleteItemsHtml(coverPages[idx], idx);
          dd.classList.add("open");
        }
      }
    }
  });

  document.addEventListener("mousedown", (e) => {
    if (!e.target.closest(".search-input-wrap")) {
      let changed = false;
      coverPages.forEach((s) => {
        if (s.acOpen) { s.acOpen = false; s.acIndex = -1; changed = true; }
      });
      if (changed) {
        document.querySelectorAll('[data-role="ac-dropdown"]').forEach((el) => el.classList.remove("open"));
      }
    }
  });

  panelsList.addEventListener("keydown", (e) => {
    const target = e.target;
    if (target.dataset.action !== "search-drug") return;
    const idx = parseInt(target.dataset.slot, 10);
    if (isNaN(idx) || !coverPages[idx]) return;

    const matches = getFilteredMiniboxItems(coverPages[idx]);
    const card = target.closest(".cover-input-card");
    const dd = card.querySelector('[data-role="ac-dropdown"]');

    if (e.key === "ArrowDown") {
      e.preventDefault();
      coverPages[idx].acOpen = true;
      if (matches.length > 0) coverPages[idx].acIndex = (coverPages[idx].acIndex + 1) % matches.length;
      if (dd) {
        dd.innerHTML = buildAutocompleteItemsHtml(coverPages[idx], idx);
        dd.classList.add("open");
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      coverPages[idx].acOpen = true;
      if (matches.length > 0) {
        coverPages[idx].acIndex = coverPages[idx].acIndex <= 0 ? matches.length - 1 : coverPages[idx].acIndex - 1;
      }
      if (dd) {
        dd.innerHTML = buildAutocompleteItemsHtml(coverPages[idx], idx);
        dd.classList.add("open");
      }
    } else if (e.key === "Enter" && coverPages[idx].acOpen && matches.length > 0) {
      e.preventDefault();
      const pickIdx = coverPages[idx].acIndex >= 0 ? coverPages[idx].acIndex : 0;
      const picked = matches[pickIdx];
      if (picked) {
        coverPages[idx].itemCode = picked.itemCode;
        coverPages[idx].acOpen = false;
        coverPages[idx].acIndex = -1;
        renderGeneratorWorkspace();
      }
    } else if (e.key === "Escape") {
      coverPages[idx].acOpen = false;
      coverPages[idx].acIndex = -1;
      if (dd) dd.classList.remove("open");
    }
  });

  panelsList.addEventListener("input", (e) => {
    const target = e.target;
    const action = target.dataset.action;
    const idx = parseInt(target.dataset.slot, 10);
    if (isNaN(idx) || !coverPages[idx]) return;

    if (action === "search-drug") {
      coverPages[idx].searchQuery = target.value;
      coverPages[idx].acOpen = true;
      coverPages[idx].acIndex = 0;

      const card = target.closest(".cover-input-card");
      const sel = card.querySelector('select[data-action="select-drug"]');
      if (sel) sel.innerHTML = buildDrugDropdownOptions(coverPages[idx]);
      const dd = card.querySelector('[data-role="ac-dropdown"]');
      if (dd) {
        dd.innerHTML = buildAutocompleteItemsHtml(coverPages[idx], idx);
        dd.classList.add("open");
      }
    } else if (action === "lot-input") {
      coverPages[idx].lotBatch = target.value;
      renderPreviewSheets();
    } else if (action === "temp-gtin-input") {
      const clean = sanitizeDigitsOnly(target.value).slice(0, 14);
      if (target.value !== clean) target.value = clean;
      coverPages[idx].tempGtin = clean;
      renderPreviewSheets();
    } else if (action === "expiry-text") {
      const digits = target.value.replace(/\D/g, "").slice(0, 8);
      let formatted = digits;
      if (digits.length > 4) formatted = `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
      else if (digits.length > 2) formatted = `${digits.slice(0, 2)}/${digits.slice(2)}`;
      if (target.value !== formatted) target.value = formatted;
      coverPages[idx].expiryDate = formatted;

      const card = target.closest(".cover-input-card");
      if (card) {
        updateSlotExpiryAlertDOM(card, formatted);
        const picker = card.querySelector('[data-action="expiry-picker"]');
        const parsed = parseExpiryDate(formatted);
        if (picker) picker.value = parsed ? parsed.iso : "";
      }
      renderPreviewSheets();
    }
  });

  panelsList.addEventListener("change", (e) => {
    const target = e.target;
    const action = target.dataset.action;
    const idx = parseInt(target.dataset.slot, 10);
    if (isNaN(idx) || !coverPages[idx]) return;

    if (action === "select-drug") {
      coverPages[idx].itemCode = target.value;
      coverPages[idx].acOpen = false;
      renderGeneratorWorkspace();
    } else if (action === "expiry-picker") {
      const iso = target.value;
      if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
        const [yyyy, mm, dd] = iso.split("-");
        coverPages[idx].expiryDate = `${dd}/${mm}/${yyyy}`;
        renderGeneratorWorkspace();
      }
    }
  });

  panelsList.addEventListener("mousedown", (e) => {
    const suggestion = e.target.closest('[data-action="pick-suggestion"]');
    if (!suggestion) return;
    e.preventDefault();
    const idx = parseInt(suggestion.dataset.slot, 10);
    const code = suggestion.dataset.code || "";
    if (!isNaN(idx) && coverPages[idx]) {
      coverPages[idx].itemCode = code;
      coverPages[idx].acOpen = false;
      coverPages[idx].acIndex = -1;
      renderGeneratorWorkspace();
    }
  });

  panelsList.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;
    const idx = parseInt(btn.dataset.slot, 10);
    if (isNaN(idx) || !coverPages[idx]) return;

    if (action === "open-camera-ocr") {
      openScannerModalForSlot(idx);
    } else if (action === "assign-placeholder-gtin") {
      const slot = coverPages[idx];
      const dbIdx = database.findIndex((d) => d.itemCode === slot.itemCode);
      const unique14 = generateNextUniquePlaceholderGtin14();
      if (dbIdx !== -1 && unique14) {
        database[dbIdx].gtin13 = unique14;
        saveDatabase();
        renderGeneratorWorkspace();
        showToast(`Saved placeholder GTIN ${unique14} to ${slot.itemCode}`);
      }
    } else if (action === "clear-search") {
      coverPages[idx].searchQuery = "";
      coverPages[idx].acOpen = false;
      renderLeftPanels();
    } else if (action === "clear-slot") {
      coverPages[idx] = { id: coverPages[idx].id, itemCode: "", searchQuery: "", lotBatch: "", expiryDate: "", tempGtin: "", acOpen: false, acIndex: -1 };
      renderGeneratorWorkspace();
    } else if (action === "copy-prev" && idx > 0) {
      const prev = coverPages[idx - 1];
      coverPages[idx] = { ...prev, id: coverPages[idx].id, acOpen: false, acIndex: -1 };
      renderGeneratorWorkspace();
      showToast(`Copied Label #${idx} into #${idx + 1}`);
    } else if (action === "remove-slot" && coverPages.length > 1) {
      coverPages.splice(idx, 1);
      renderGeneratorWorkspace();
    }
  });

  // Camera OCR Scanner Modal Events
  document.getElementById("closeScannerModalBtn").addEventListener("click", closeScannerModal);
  document.getElementById("cancelScannerBtn").addEventListener("click", closeScannerModal);
  document.getElementById("startLiveCamBtn").addEventListener("click", startLiveCameraInModal);

  document.getElementById("switchCamBtn").addEventListener("click", () => {
    scannerState.facingMode = scannerState.facingMode === "environment" ? "user" : "environment";
    startLiveCameraInModal();
  });

  document.getElementById("torchCamBtn").addEventListener("click", async () => {
    if (!scannerState.camController) return;
    const ok = await scannerState.camController.setTorch(!scannerState.camController.torchOn);
    if (ok) {
      document.getElementById("torchCamBtn").textContent = scannerState.camController.torchOn ? "Flash ON" : "Flash";
    }
  });

  document.getElementById("camZoomSlider").addEventListener("input", (e) => {
    if (scannerState.camController) scannerState.camController.setZoom(e.target.value);
  });

  document.getElementById("captureRoiBtn").addEventListener("click", async () => {
    if (!scannerState.camController) return;
    try {
      const canvas = scannerState.camController.captureRoi(CAPTURE_FREEZE_ROI, 0);
      scannerState.capturedCanvas = canvas;
      scannerState.rotationDeg = 0;
      scannerState.preprocessMode = "contrast";
      scannerState.camController.stop();
      showCapturedStage(true);
      await processCapturedCanvas();
    } catch (err) {
      showToast(err.message || "Capture failed");
    }
  });

  document.getElementById("toggleAutoScanBtn").addEventListener("click", () => {
    scannerState.autoScanEnabled = !scannerState.autoScanEnabled;
    updateLatchUI();
  });

  document.getElementById("rescanBoxIdBtn").addEventListener("click", () => {
    resetBoxIdLatch();
    showToast("Phase 1: Aim at drug box to re-identify item");
  });

  document.getElementById("rescanLotExpBtn").addEventListener("click", () => {
    resetLotExpLatches();
    showToast("Phase 2: Aim at LOT & EXP flap to re-capture both");
  });

  document.getElementById("ocrDrugLockBtn").addEventListener("click", () => {
    if (scannerState.drugLatched) {
      scannerState.drugLatched = false;
      scannerState.drugPreselected = false;
      document.getElementById("ocrDrugResultSelect").value = "";
      const badge = document.getElementById("ocrDrugMatchBadge");
      if (badge) {
        badge.className = "status-badge badge-gray";
        badge.textContent = "Auto-detecting...";
      }
      updateLatchUI();
    } else if (document.getElementById("ocrDrugResultSelect").value) {
      scannerState.drugLatched = true;
      updateLatchUI();
    }
  });

  document.getElementById("ocrLotLockBtn").addEventListener("click", () => {
    if (scannerState.lotLatched) {
      scannerState.lotLatched = false;
      scannerState.ocrLotCand = "";
      scannerState.ocrLotCount = 0;
      document.getElementById("ocrLotResultInput").value = "";
      updateLatchUI();
    } else if (document.getElementById("ocrLotResultInput").value.trim()) {
      scannerState.lotLatched = true;
      updateLatchUI();
    }
  });

  document.getElementById("ocrExpLockBtn").addEventListener("click", () => {
    if (scannerState.expLatched) {
      scannerState.expLatched = false;
      scannerState.ocrExpCand = "";
      scannerState.ocrExpCount = 0;
      document.getElementById("ocrExpResultInput").value = "";
      updateLatchUI();
    } else if (document.getElementById("ocrExpResultInput").value.trim()) {
      scannerState.expLatched = true;
      updateLatchUI();
    }
  });

  document.getElementById("ocrDrugResultSelect").addEventListener("change", (e) => {
    const val = e.target.value;
    scannerState.drugPreselected = false;
    hideDrugSwitchSuggestion();
    scannerState.drugLatched = Boolean(val);
    const badge = document.getElementById("ocrDrugMatchBadge");
    if (badge) {
      badge.className = val ? "status-badge badge-blue" : "status-badge badge-gray";
      badge.textContent = val ? "Manual Select" : "Auto-detecting...";
    }
    updateLatchUI();
  });

  document.getElementById("ocrDrugSwitchPrompt").addEventListener("click", (e) => {
    const btn = e.target.closest('[data-action="accept-drug-switch"]');
    if (!btn || !scannerState.pendingSwitchCode) return;
    const code = scannerState.pendingSwitchCode;
    scannerState.drugLatched = false;
    scannerState.drugPreselected = false;
    latchDrugItem(code, "Confirmed Switch", "badge-green", false);
  });

  document.getElementById("ocrLotResultInput").addEventListener("input", (e) => {
    scannerState.lotLatched = Boolean(e.target.value.trim());
    updateLatchUI();
  });

  document.getElementById("ocrExpResultInput").addEventListener("input", (e) => {
    scannerState.expLatched = Boolean(e.target.value.trim());
    updateLatchUI();
  });

  document.getElementById("nativeCameraFileInput").addEventListener("change", async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      if (scannerState.camController) scannerState.camController.stop();
      const img = await loadImageFile(file);
      scannerState.capturedCanvas = cropAndRotateCanvas(img, null, 0, 1400);
      scannerState.rotationDeg = 0;
      scannerState.preprocessMode = "contrast";
      showCapturedStage(true);
      await processCapturedCanvas();
    } catch (err) {
      showToast("Failed to load image: " + (err.message || String(err)));
    }
  });

  document.getElementById("retakeScanBtn").addEventListener("click", () => {
    scannerState.capturedCanvas = null;
    startLiveCameraInModal();
  });

  document.getElementById("rotateImgBtn").addEventListener("click", async () => {
    if (!scannerState.capturedCanvas || scannerState.isBusy) return;
    scannerState.rotationDeg = (scannerState.rotationDeg + 90) % 360;
    await processCapturedCanvas();
  });

  document.getElementById("invertImgBtn").addEventListener("click", async () => {
    if (!scannerState.capturedCanvas || scannerState.isBusy) return;
    scannerState.preprocessMode = scannerState.preprocessMode === "invert" ? "contrast" : "invert";
    await processCapturedCanvas();
  });

  document.getElementById("dotMatrixImgBtn").addEventListener("click", async () => {
    if (!scannerState.capturedCanvas || scannerState.isBusy) return;
    scannerState.preprocessMode = scannerState.preprocessMode === "dotmatrix" ? "contrast" : "dotmatrix";
    await processCapturedCanvas();
  });

  document.getElementById("binaryImgBtn").addEventListener("click", async () => {
    if (!scannerState.capturedCanvas || scannerState.isBusy) return;
    scannerState.preprocessMode = "binary";
    await processCapturedCanvas();
  });

  document.getElementById("rerunOcrBtn").addEventListener("click", async () => {
    if (!scannerState.capturedCanvas || scannerState.isBusy) return;
    await processCapturedCanvas();
  });

  document.getElementById("ocrLotAltsWrap").addEventListener("click", (e) => {
    const chip = e.target.closest("[data-alt-lot]");
    if (!chip) return;
    document.getElementById("ocrLotResultInput").value = chip.dataset.altLot || "";
    scannerState.lotLatched = true;
    updateLatchUI();
  });

  document.getElementById("applyOcrResultBtn").addEventListener("click", () => {
    const idx = scannerState.targetSlotIdx;
    if (!coverPages[idx]) return;

    const pickedCode = document.getElementById("ocrDrugResultSelect").value;
    if (pickedCode) {
      coverPages[idx].itemCode = pickedCode;
      coverPages[idx].searchQuery = "";
      coverPages[idx].acOpen = false;
    }

    const activeItem = getEligibleMiniboxItems().find((i) => i.itemCode === coverPages[idx].itemCode);
    if (scannerState.detectedGtin14 && (!activeItem || !sanitizeDigitsOnly(activeItem.gtin13))) {
      coverPages[idx].tempGtin = scannerState.detectedGtin14;
    }

    if (gs1FieldsEnabled) {
      const lotVal = document.getElementById("ocrLotResultInput").value.trim().toUpperCase();
      let expVal = document.getElementById("ocrExpResultInput").value.trim();

      if (expVal && !parseExpiryDate(expVal)) {
        const reparsed = parsePharmaceuticalOcr(`EXP ${expVal}`);
        if (reparsed.expiryDisplay) expVal = reparsed.expiryDisplay;
      }

      coverPages[idx].lotBatch = lotVal;
      coverPages[idx].expiryDate = expVal;
    }

    closeScannerModal();
    renderGeneratorWorkspace();
    const parts = [];
    if (pickedCode) parts.push(pickedCode);
    if (gs1FieldsEnabled) parts.push("Batch & Expiry");
    showToast(`Applied ${parts.join(" + ") || "scan"} to Label #${idx + 1}`);
  });

  // Reference Photos Modal Events
  document.getElementById("closeRefModalBtn").addEventListener("click", closeRefImagesModal);
  document.getElementById("doneRefModalBtn").addEventListener("click", closeRefImagesModal);

  document.getElementById("refToggleCamBtn").addEventListener("click", () => {
    if (refModalState.camActive) stopRefModalCamera();
    else startRefModalCamera();
  });

  document.getElementById("refSwitchCamBtn").addEventListener("click", () => {
    refModalState.facingMode = refModalState.facingMode === "environment" ? "user" : "environment";
    startRefModalCamera();
  });

  document.getElementById("refSnapBtn").addEventListener("click", async () => {
    if (!refModalState.camController?.isReady()) return;
    try {
      const roi = refModalState.camController.captureRoi(LIVE_AUTO_ROI, 0, 640);
      await RefImageStore.addImageFromSource(refModalState.itemCode, roi);
      renderRefThumbsGrid();
      showToast(`Saved photo (${RefImageStore.getCount(refModalState.itemCode)}/${MAX_REF_IMAGES_PER_ITEM})`);
    } catch (err) {
      showToast(err.message || "Could not save reference photo");
    }
  });

  document.getElementById("refPhotoFileInput").addEventListener("change", async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (files.length === 0) return;

    let added = 0;
    for (const file of files) {
      if (RefImageStore.getCount(refModalState.itemCode) >= MAX_REF_IMAGES_PER_ITEM) {
        showToast(`Reached max ${MAX_REF_IMAGES_PER_ITEM} photos for ${refModalState.itemCode}`);
        break;
      }
      try {
        const img = await loadImageFile(file);
        await RefImageStore.addImageFromSource(refModalState.itemCode, img);
        added++;
      } catch (err) {
        showToast("Skipped file: " + (err.message || String(err)));
      }
    }
    if (added > 0) {
      renderRefThumbsGrid();
      showToast(`Saved ${added} reference photo${added === 1 ? "" : "s"}`);
    }
  });

  document.getElementById("refThumbsGrid").addEventListener("click", async (e) => {
    const delBtn = e.target.closest('[data-action="del-ref-photo"]');
    if (!delBtn) return;
    await RefImageStore.removeImage(refModalState.itemCode, delBtn.dataset.imgId);
    renderRefThumbsGrid();
  });

  document.getElementById("refClearAllBtn").addEventListener("click", async () => {
    await RefImageStore.clearImages(refModalState.itemCode);
    renderRefThumbsGrid();
    showToast(`Cleared reference photos for ${refModalState.itemCode}`);
  });

  // Database Manager Events
  document.getElementById("dbSearchInput").addEventListener("input", renderDbTable);

  document.getElementById("dbFilterPills").addEventListener("click", (e) => {
    const pill = e.target.closest("[data-filter]");
    if (!pill) return;
    activeDbFilter = pill.dataset.filter;
    renderDbTable();
  });

  document.getElementById("showDupsOnlyBtn").addEventListener("click", () => {
    activeDbFilter = "DUPLICATES";
    renderDbTable();
  });

  document.getElementById("showNonMiniboxCheckbox").addEventListener("change", (e) => {
    showNonMiniboxItems = Boolean(e.target.checked);
    localStorage.setItem(SHOW_NON_MINIBOX_KEY, String(showNonMiniboxItems));
    renderDbTable();
  });

  document.getElementById("gs1ModeToggleCheckbox").addEventListener("change", (e) => {
    gs1FieldsEnabled = Boolean(e.target.checked);
    localStorage.setItem(GS1_FIELDS_ENABLED_KEY, String(gs1FieldsEnabled));
    renderDbTable();
    showToast(gs1FieldsEnabled ? "GS1 2D Barcode mode enabled" : "GS1 2D Barcode mode hidden");
  });

  document.getElementById("checkerModeToggleCheckbox").addEventListener("change", (e) => {
    checkerFieldsEnabled = Boolean(e.target.checked);
    localStorage.setItem(CHECKER_FIELDS_ENABLED_KEY, String(checkerFieldsEnabled));
    syncCheckerToggleUI();
    showToast(checkerFieldsEnabled ? "1st & 2nd Checker enabled on labels" : "1st & 2nd Checker hidden on labels");
  });

  document.getElementById("autoFillGtinBtn").addEventListener("click", () => {
    let filledCount = 0;
    database.forEach((item) => {
      if (!sanitizeDigitsOnly(item.gtin13)) {
        const nextGtin = generateNextUniquePlaceholderGtin14();
        if (nextGtin) { item.gtin13 = nextGtin; filledCount++; }
      }
    });
    if (filledCount > 0) {
      saveDatabase();
      renderDbTable();
      showToast(`Generated ${filledCount} unique 0200... placeholder GTINs`);
    } else {
      showToast("All rows already have a GTIN");
    }
  });

  document.getElementById("addDbItemBtn").addEventListener("click", () => {
    database.unshift(normalizeRecord({
      box: "A", binNo: "", bulkLoc: "X",
      itemCode: "NEW" + String(database.length + 1).padStart(2, "0"),
      drugName: "NEW MEDICATION ITEM", brand: "", packSize: "1", maxFilling: "10",
      scanCode: "", manualPickStation: "", widthMm: "", lengthMm: "", heightMm: "",
      miniboxItem: "Yes", gtin13: ""
    }));
    saveDatabase();
    renderDbTable();
    showToast("Added new item to database");
  });

  document.getElementById("exportXlsxBtn").addEventListener("click", exportDatabaseToXlsx);

  const xlsxFileInput = document.getElementById("xlsxFileInput");
  document.getElementById("importXlsxBtn").addEventListener("click", () => {
    xlsxFileInput.value = "";
    xlsxFileInput.click();
  });

  xlsxFileInput.addEventListener("change", async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const rows2D = await ExcelXlsxCodec.parseXlsxFile(buf);
      const mapped = map2DRowsToDatabaseRecords(rows2D);
      if (mapped.length === 0) {
        showToast("No valid rows found in Excel file");
        return;
      }
      pendingImportedRecords = mapped;
      document.getElementById("importChoiceSummary").textContent =
        `Found ${mapped.length} record${mapped.length === 1 ? "" : "s"} in "${file.name}".`;
      document.getElementById("importChoiceModal").classList.add("open");
    } catch (err) {
      showToast("Could not read .xlsx file: " + err.message);
    }
  });

  document.getElementById("cancelImportChoiceBtn").addEventListener("click", () => {
    document.getElementById("importChoiceModal").classList.remove("open");
    pendingImportedRecords = [];
  });

  document.getElementById("mergeImportBtn").addEventListener("click", () => {
    document.getElementById("importChoiceModal").classList.remove("open");
    applyImportedRecords(pendingImportedRecords, "MERGE");
    pendingImportedRecords = [];
  });

  document.getElementById("replaceImportBtn").addEventListener("click", () => {
    document.getElementById("importChoiceModal").classList.remove("open");
    applyImportedRecords(pendingImportedRecords, "REPLACE");
    pendingImportedRecords = [];
  });

  document.getElementById("openPasteModalBtn").addEventListener("click", () => {
    document.getElementById("pasteExcelTextarea").value = "";
    document.getElementById("pasteExcelModal").classList.add("open");
  });

  document.getElementById("cancelPasteModalBtn").addEventListener("click", () => {
    document.getElementById("pasteExcelModal").classList.remove("open");
  });

  function handlePasteImport(mode) {
    const text = document.getElementById("pasteExcelTextarea").value || "";
    const lines = text.split(/\r?\n/).filter((l) => l.trim() !== "");
    const rows2D = lines.map((line) => line.split("\t").map((c) => c.trim()));
    const mapped = map2DRowsToDatabaseRecords(rows2D);
    document.getElementById("pasteExcelModal").classList.remove("open");
    applyImportedRecords(mapped, mode);
  }

  document.getElementById("mergePasteBtn").addEventListener("click", () => handlePasteImport("MERGE"));
  document.getElementById("replacePasteBtn").addEventListener("click", () => handlePasteImport("REPLACE"));

  document.getElementById("dbTableHeaderRow").addEventListener("click", (e) => {
    const th = e.target.closest("th.sortable-th");
    if (!th) return;
    const key = th.dataset.sort;
    if (sortConfig.key !== key) sortConfig = { key, direction: "asc" };
    else if (sortConfig.direction === "asc") sortConfig = { key, direction: "desc" };
    else sortConfig = { key: null, direction: null };
    renderDbTable();
  });

  const dbTbody = document.getElementById("dbTableBody");
  dbTbody.addEventListener("input", (e) => {
    const target = e.target;
    const idx = parseInt(target.dataset.idx, 10);
    const field = target.dataset.field;
    if (isNaN(idx) || !field || !database[idx]) return;

    if (field === "manualPickStation") {
      const clean = sanitizeDigitsOnly(target.value);
      if (target.value !== clean) target.value = clean;
      database[idx].manualPickStation = clean;
      saveDatabase();
    } else if (field === "widthMm" || field === "lengthMm" || field === "heightMm") {
      const clean = sanitizeDecimalNumber(target.value);
      if (target.value !== clean) target.value = clean;
      database[idx][field] = clean;
      saveDatabase();
      if (field === "widthMm") {
        const trackEl = document.getElementById(`dbTrack_${idx}`);
        if (trackEl) {
          const trk = calculateTrackFromWidth(clean);
          trackEl.textContent = trk || "—";
          trackEl.classList.toggle("is-empty", !trk);
        }
      }
    } else if (field === "scanCode") {
      const up = target.value.toUpperCase();
      if (target.value !== up) target.value = up;
      database[idx].scanCode = up.trim();
      saveDatabase();
    } else if (field === "gtin13") {
      const cleanDigits = sanitizeDigitsOnly(target.value).slice(0, 14);
      if (target.value !== cleanDigits) target.value = cleanDigits;
      database[idx].gtin13 = cleanDigits;
      saveDatabase();

      const typeBadge = document.getElementById(`dbGtinType_${idx}`);
      if (typeBadge) {
        const gInfo = classifyGtin(cleanDigits);
        typeBadge.className = `status-badge ${gInfo.badgeClass}`;
        typeBadge.textContent = gInfo.label;
      }
      const genBtn = target.closest("tr")?.querySelector('[data-action="gen-gtin"]');
      if (genBtn) genBtn.disabled = cleanDigits.length > 0;
    }
  });

  dbTbody.addEventListener("change", (e) => {
    const target = e.target;
    const idx = parseInt(target.dataset.idx, 10);
    const field = target.dataset.field;
    if (isNaN(idx) || !field || !database[idx]) return;

    if (field === "miniboxItem") {
      const val = target.value === "No" ? "No" : "Yes";
      database[idx].miniboxItem = val;
      saveDatabase();
      if (val === "No") {
        const code = database[idx].itemCode;
        coverPages.forEach((s) => { if (s.itemCode === code) s.itemCode = ""; });
      }
      renderDbTable();
    } else if (field === "gtin13") {
      database[idx].gtin13 = sanitizeDigitsOnly(target.value).slice(0, 14);
      saveDatabase();
      renderDbTable();
    } else if (["box", "binNo", "bulkLoc", "itemCode", "drugName", "brand", "scanCode"].includes(field)) {
      const prevCode = field === "itemCode" ? database[idx].itemCode : "";
      const nextVal = target.value.trim().toUpperCase();
      database[idx][field] = nextVal;
      saveDatabase();
      if (field === "itemCode" && prevCode && nextVal && prevCode !== nextVal) {
        RefImageStore.renameItemCode(prevCode, nextVal).then(() => renderDbTable());
        return;
      }
      renderDbTable();
    } else if (field === "packSize" || field === "maxFilling") {
      database[idx][field] = target.value.trim();
      saveDatabase();
      renderDbTable();
    }
  });

  dbTbody.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;
    const idx = parseInt(btn.dataset.idx, 10);
    if (isNaN(idx) || !database[idx]) return;

    if (action === "use-row") {
      const rec = database[idx];
      if (!isMiniboxYes(rec)) return;
      let targetSlotIdx = coverPages.findIndex((s) => !s.itemCode);
      if (targetSlotIdx === -1) targetSlotIdx = 0;
      coverPages[targetSlotIdx].itemCode = rec.itemCode;
      coverPages[targetSlotIdx].searchQuery = "";
      coverPages[targetSlotIdx].acOpen = false;
      switchView("GENERATOR");
      showToast(`Loaded ${rec.itemCode} into Label #${targetSlotIdx + 1}`);
    } else if (action === "gen-gtin") {
      if (sanitizeDigitsOnly(database[idx].gtin13).length > 0) return;
      const unique14 = generateNextUniquePlaceholderGtin14();
      if (unique14) {
        database[idx].gtin13 = unique14;
        saveDatabase();
        renderDbTable();
        showToast(`Assigned placeholder GTIN ${unique14} to ${database[idx].itemCode}`);
      }
    } else if (action === "manage-ref-photos") {
      openRefImagesModal(idx);
    } else if (action === "delete-row") {
      pendingDeleteIdx = idx;
      const rec = database[idx];
      document.getElementById("deleteConfirmMessage").textContent =
        `Are you sure you want to delete "${rec.itemCode} — ${rec.drugName}"?`;
      document.getElementById("deleteConfirmModal").classList.add("open");
    }
  });

  document.getElementById("cancelDeleteBtn").addEventListener("click", () => {
    document.getElementById("deleteConfirmModal").classList.remove("open");
    pendingDeleteIdx = null;
  });

  document.getElementById("confirmDeleteBtn").addEventListener("click", () => {
    if (pendingDeleteIdx !== null && database[pendingDeleteIdx]) {
      const removed = database.splice(pendingDeleteIdx, 1)[0];
      coverPages.forEach((s) => { if (s.itemCode === removed.itemCode) s.itemCode = ""; });
      RefImageStore.clearImages(removed.itemCode);
      saveDatabase();
      renderDbTable();
      showToast(`Deleted ${removed.itemCode}`);
    }
    document.getElementById("deleteConfirmModal").classList.remove("open");
    pendingDeleteIdx = null;
  });
});
