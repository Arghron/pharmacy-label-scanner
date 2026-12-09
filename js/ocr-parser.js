/**
 * Comprehensive Pharmaceutical Packaging OCR Parser
 * Supports English, Traditional/Simplified Chinese (HK HA), EMA QRD Multilingual,
 * ISO 15223-1 symbols ([LOT], hourglass), GS1 HRI (01)/(10)/(11)/(17)/(21)/(7003),
 * Taiwan ROC & Japanese Reiwa calendars, S/N exclusion, bbox visual-row reconstruction,
 * and all 5+ spatial print layouts.
 */

const MONTH_MAP = Object.freeze({
  JAN: 1, JANUARY: 1,
  FEB: 2, FEBRUARY: 2,
  MAR: 3, MARCH: 3,
  APR: 4, APRIL: 4,
  MAY: 5,
  JUN: 6, JUNE: 6,
  JUL: 7, JULY: 7,
  AUG: 8, AUGUST: 8,
  SEP: 9, SEPT: 9, SEPTEMBER: 9,
  OCT: 10, OCTOBER: 10,
  NOV: 11, NOVEMBER: 11,
  DEC: 12, DECEMBER: 12,
  // French
  JANV: 1, JANVIER: 1,
  FEV: 2, FEVR: 2, FEVRIER: 2,
  MARS: 3,
  AVR: 4, AVRIL: 4,
  MAI: 5,
  JUIN: 6,
  JUIL: 7, JUILLET: 7,
  AOUT: 8,
  OCTOBRE: 10,
  NOVEMBRE: 11,
  DECEMBRE: 12,
  // German
  JANUAR: 1,
  FEBRUAR: 2,
  MAERZ: 3, MARZ: 3, MRZ: 3, MAR: 3,
  JUNI: 6,
  JULI: 7,
  OKT: 10, OKTOBER: 10,
  DEZ: 12, DEZEMBER: 12,
  // Spanish / Portuguese / Italian
  ENE: 1, ENERO: 1, GEN: 1, GENNAIO: 1,
  FEBBRAIO: 2, FEBRERO: 2,
  MARZO: 3, MARCO: 3,
  ABR: 4, ABRIL: 4, APRILE: 4,
  MAYO: 5, MAG: 5, MAGGIO: 5, MAIO: 5,
  JUNIO: 6, GIU: 6, GIUGNO: 6, JUNHO: 6,
  JULIO: 7, LUG: 7, LUGLIO: 7, JULHO: 7,
  AGO: 8, AGOSTO: 8,
  SET: 9, SETTEMBRE: 9, SETEMBRO: 9,
  OTT: 10, OTTOBRE: 10, OCTUBRE: 10, OUT: 10,
  DIC: 12, DICIEMBRE: 12, DICEMBRE: 12, DEZEMBRO: 12
});

const MONTH_NAMES_ALT = Object.keys(MONTH_MAP)
  .sort((a, b) => b.length - a.length)
  .join("|");

const PHARMA_NOISE_WORDS = new Set([
  "TABLET", "TABLETS", "TAB", "TABS", "CAPSULE", "CAPSULES", "CAP", "CAPS",
  "INHALER", "CREAM", "OINTMENT", "GEL", "SPRAY", "SOLUTION", "SUSPENSION",
  "INJECTION", "AMPOULE", "VIAL", "SYRUP", "DROPS", "PATCH", "POWDER",
  "STORE", "BELOW", "ABOVE", "KEEP", "OUT", "REACH", "CHILDREN", "DOSE", "DOSES",
  "PACK", "BLISTER", "BOX", "ORAL", "TOPICAL", "NASAL", "EYE", "EAR",
  "MG", "MCG", "UG", "ML", "GM", "GRAM", "GRAMS", "KG", "IU", "PERCENT",
  "LOT", "BATCH", "EXP", "EXPIRY", "DATE", "MFG", "MFD", "PROD", "FAB", "SN",
  "SERIAL", "USE", "BEFORE", "BEST", "VALID", "UNTIL", "THRU", "THROUGH", "AFTER",
  "DISCARD", "CONTROL", "NUMBER", "CODE", "PHARMACY", "HOSPITAL", "AUTHORITY",
  "ONLY", "FOR", "EXTERNAL", "INTERNAL", "ROOM", "TEMP", "TEMPERATURE",
  "PROTECT", "LIGHT", "MOISTURE", "HEAT", "DRY", "PLACE", "COOL",
  "MADE", "CHINA", "GERMANY", "FRANCE", "UK", "USA", "JAPAN", "TAIWAN", "SWITZERLAND",
  "HONG", "KONG", "LIMITED", "LTD", "CO", "INC", "CORP", "PHARMA", "EQUIV"
]);

export function normalizeInputText(raw) {
  let out = String(raw || "");
  out = out.replace(/[\uFF01-\uFF5E]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0xFEE0)
  );
  out = out.replace(/[\u3000\u00A0\u200B-\u200D\uFEFF]/g, " ");
  out = out.replace(/[‐‑‒–—―]/g, "-");
  out = out.replace(/[／⁄]/g, "/");
  out = out.replace(/[：]/g, ":");
  out = out.replace(/[．。]/g, ".");
  out = out.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  out = out
    .replace(/[łŁ]/g, (c) => (c === "Ł" ? "L" : "l"))
    .replace(/[øØ]/g, (c) => (c === "Ø" ? "O" : "o"))
    .replace(/[æÆ]/g, "AE")
    .replace(/[œŒ]/g, "OE");
  return out;
}

export function fixOcrNumericToken(token) {
  return String(token || "")
    .replace(/[ODQodq]/g, "0")
    .replace(/[Il|!]/g, "1")
    .replace(/[Zz]/g, "2")
    .replace(/[Ss]/g, "5")
    .replace(/[Gg]/g, "6")
    .replace(/[Bb]/g, "8");
}

function isLeapYear(y) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

function daysInMonth(year, month) {
  const days = [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return days[month - 1] || 31;
}

function buildNormalizedDate(year, month, day, opts = {}) {
  const {
    monthOnly = false,
    useZeroDayPlaceholder = false,
    rawMatch = "",
    format = ""
  } = opts;

  if (year < 2000 || year > 2099 || month < 1 || month > 12) return null;

  const maxDay = daysInMonth(year, month);
  let finalDay = day;
  let endOfMonthApplied = false;

  if (monthOnly || day === 0) {
    if (useZeroDayPlaceholder) {
      finalDay = 0;
    } else {
      finalDay = maxDay;
      endOfMonthApplied = true;
    }
  } else if (day < 1 || day > maxDay) {
    return null;
  }

  const yy = String(year).slice(-2);
  const mm = String(month).padStart(2, "0");
  const dd = String(finalDay).padStart(2, "0");
  const ddDisplay = finalDay === 0 ? String(maxDay).padStart(2, "0") : dd;

  return {
    year,
    month,
    day: finalDay,
    display: `${ddDisplay}/${mm}/${year}`,
    yymmdd: `${yy}${mm}${dd}`,
    iso: `${year}-${mm}-${ddDisplay}`,
    monthOnly,
    endOfMonthApplied,
    rawMatch,
    format,
    sortValue: year * 10000 + month * 100 + (finalDay === 0 ? maxDay : finalDay)
  };
}

function expandTwoDigitYear(yy) {
  return 2000 + yy;
}

export function parseSingleDate(rawStr, options = {}) {
  const candidates = findDateCandidates(rawStr, options);
  return candidates.length > 0 ? candidates[0] : null;
}

export function findDateCandidates(segment, options = {}) {
  const {
    allowUnanchoredShort4 = false,
    useZeroDayPlaceholder = false
  } = options;

  const text = normalizeInputText(segment);
  const results = [];
  const occupied = [];

  function overlaps(start, end) {
    return occupied.some(([s, e]) => start < e && end > s);
  }

  function addMatch(start, end, normDate) {
    if (!normDate) return;
    if (overlaps(start, end)) return;
    occupied.push([start, end]);
    results.push({ ...normDate, start, end });
  }

  const N2 = "[0-9ODQIl|ZSGB]{1,2}";
  const N2_STRICT = "[0-9ODQIl|ZSGB]{2}";
  const N4_YEAR = "(?:20|19|2O|1O)[0-9ODQIl|ZSGB]{2}";
  const N3_ROC = "1[1-4][0-9ODQIl|ZSGB]";
  const SEP = "[\\s./-]+";

  // 1) Chinese explicit dates + Reiwa + ROC CJK
  {
    const reReiwaCjk = new RegExp(`(?:令和|R)\\s*(${N2})\\s*年\\s*(${N2})\\s*月(?:\\s*(${N2})\\s*日?)?`, "gi");
    let m;
    while ((m = reReiwaCjk.exec(text)) !== null) {
      const rYear = parseInt(fixOcrNumericToken(m[1]), 10);
      const month = parseInt(fixOcrNumericToken(m[2]), 10);
      const day = m[3] ? parseInt(fixOcrNumericToken(m[3]), 10) : 0;
      if (rYear >= 1 && rYear <= 40) {
        addMatch(m.index, m.index + m[0].length, buildNormalizedDate(2018 + rYear, month, day, {
          monthOnly: !m[3], useZeroDayPlaceholder, rawMatch: m[0], format: "REIWA_CJK"
        }));
      }
    }

    const reRocCjk = new RegExp(`(?:民國|民国)?\\s*(${N3_ROC})\\s*年\\s*(${N2})\\s*月(?:\\s*(${N2})\\s*日?)?`, "gi");
    while ((m = reRocCjk.exec(text)) !== null) {
      const rocY = parseInt(fixOcrNumericToken(m[1]), 10);
      const month = parseInt(fixOcrNumericToken(m[2]), 10);
      const day = m[3] ? parseInt(fixOcrNumericToken(m[3]), 10) : 0;
      if (rocY >= 113 && rocY <= 140) {
        addMatch(m.index, m.index + m[0].length, buildNormalizedDate(1911 + rocY, month, day, {
          monthOnly: !m[3], useZeroDayPlaceholder, rawMatch: m[0], format: "ROC_CJK"
        }));
      }
    }

    const reCjk = new RegExp(`(${N4_YEAR})\\s*年\\s*(${N2})\\s*月(?:\\s*(${N2})\\s*日?)?`, "gi");
    while ((m = reCjk.exec(text)) !== null) {
      const year = parseInt(fixOcrNumericToken(m[1]), 10);
      const month = parseInt(fixOcrNumericToken(m[2]), 10);
      const day = m[3] ? parseInt(fixOcrNumericToken(m[3]), 10) : 0;
      addMatch(m.index, m.index + m[0].length, buildNormalizedDate(year, month, day, {
        monthOnly: !m[3], useZeroDayPlaceholder, rawMatch: m[0], format: "CJK_YMD"
      }));
    }
  }

  // 2) Japanese Reiwa numeric: R10.08 or R10/08/31
  {
    const reReiwa = new RegExp(`\\bR\\s*(${N2})[./-](${N2})(?:[./-](${N2}))?\\b`, "gi");
    let m;
    while ((m = reReiwa.exec(text)) !== null) {
      const rYear = parseInt(fixOcrNumericToken(m[1]), 10);
      const month = parseInt(fixOcrNumericToken(m[2]), 10);
      const day = m[3] ? parseInt(fixOcrNumericToken(m[3]), 10) : 0;
      if (rYear >= 1 && rYear <= 40 && month >= 1 && month <= 12) {
        addMatch(m.index, m.index + m[0].length, buildNormalizedDate(2018 + rYear, month, day, {
          monthOnly: !m[3], useZeroDayPlaceholder, rawMatch: m[0], format: "REIWA_NUM"
        }));
      }
    }
  }

  // 3) Category C: Alphanumeric / Text Month Formats
  {
    const reDdMmmYyyy = new RegExp(
      `\\b(${N2})[\\s./-]*(${MONTH_NAMES_ALT})[.,\\s./-]*(${N4_YEAR}|${N2_STRICT})\\b`,
      "gi"
    );
    let m;
    while ((m = reDdMmmYyyy.exec(text)) !== null) {
      const day = parseInt(fixOcrNumericToken(m[1]), 10);
      const mon = MONTH_MAP[m[2].toUpperCase()];
      const yStr = fixOcrNumericToken(m[3]);
      const year = yStr.length === 4 ? parseInt(yStr, 10) : expandTwoDigitYear(parseInt(yStr, 10));
      addMatch(m.index, m.index + m[0].length, buildNormalizedDate(year, mon, day, {
        monthOnly: false, useZeroDayPlaceholder, rawMatch: m[0], format: "DD_MMM_YYYY"
      }));
    }

    const reYyyyMmm = new RegExp(`\\b(${N4_YEAR})[.,\\s./-]*(${MONTH_NAMES_ALT})\\b`, "gi");
    while ((m = reYyyyMmm.exec(text)) !== null) {
      const year = parseInt(fixOcrNumericToken(m[1]), 10);
      const mon = MONTH_MAP[m[2].toUpperCase()];
      addMatch(m.index, m.index + m[0].length, buildNormalizedDate(year, mon, 0, {
        monthOnly: true, useZeroDayPlaceholder, rawMatch: m[0], format: "YYYY_MMM"
      }));
    }

    const reMmmYyyy = new RegExp(`\\b(${MONTH_NAMES_ALT})[.,\\s./-]*(${N4_YEAR}|${N2_STRICT})\\b`, "gi");
    while ((m = reMmmYyyy.exec(text)) !== null) {
      const mon = MONTH_MAP[m[1].toUpperCase()];
      const yStr = fixOcrNumericToken(m[2]);
      const year = yStr.length === 4 ? parseInt(yStr, 10) : expandTwoDigitYear(parseInt(yStr, 10));
      addMatch(m.index, m.index + m[0].length, buildNormalizedDate(year, mon, 0, {
        monthOnly: true, useZeroDayPlaceholder, rawMatch: m[0], format: "MMM_YYYY"
      }));
    }
  }

  // 4) Category D (Taiwan ROC 3-digit year)
  {
    const reRocFull = new RegExp(`\\b(${N3_ROC})([./-])(${N2})\\2(${N2})\\b`, "g");
    let m;
    while ((m = reRocFull.exec(text)) !== null) {
      const rocY = parseInt(fixOcrNumericToken(m[1]), 10);
      const mon = parseInt(fixOcrNumericToken(m[3]), 10);
      const day = parseInt(fixOcrNumericToken(m[4]), 10);
      if (rocY >= 113 && rocY <= 140) {
        addMatch(m.index, m.index + m[0].length, buildNormalizedDate(1911 + rocY, mon, day, {
          monthOnly: false, useZeroDayPlaceholder, rawMatch: m[0], format: "ROC_YMD"
        }));
      }
    }

    const reRocYm = new RegExp(`\\b(${N3_ROC})[./-](${N2})\\b`, "g");
    while ((m = reRocYm.exec(text)) !== null) {
      const rocY = parseInt(fixOcrNumericToken(m[1]), 10);
      const mon = parseInt(fixOcrNumericToken(m[2]), 10);
      if (rocY >= 113 && rocY <= 140 && mon >= 1 && mon <= 12) {
        addMatch(m.index, m.index + m[0].length, buildNormalizedDate(1911 + rocY, mon, 0, {
          monthOnly: true, useZeroDayPlaceholder, rawMatch: m[0], format: "ROC_YM"
        }));
      }
    }
  }

  // 5) Category B (Separated Full Dates)
  {
    const reYmd4 = new RegExp(`\\b(${N4_YEAR})${SEP}(${N2})${SEP}(${N2})\\b`, "g");
    let m;
    while ((m = reYmd4.exec(text)) !== null) {
      const year = parseInt(fixOcrNumericToken(m[1]), 10);
      const mon = parseInt(fixOcrNumericToken(m[2]), 10);
      const day = parseInt(fixOcrNumericToken(m[3]), 10);
      addMatch(m.index, m.index + m[0].length, buildNormalizedDate(year, mon, day, {
        monthOnly: false, useZeroDayPlaceholder, rawMatch: m[0], format: "YYYY_MM_DD"
      }));
    }

    const reDmy4 = new RegExp(`\\b(${N2})${SEP}(${N2})${SEP}(${N4_YEAR})\\b`, "g");
    while ((m = reDmy4.exec(text)) !== null) {
      const p1 = parseInt(fixOcrNumericToken(m[1]), 10);
      const p2 = parseInt(fixOcrNumericToken(m[2]), 10);
      const year = parseInt(fixOcrNumericToken(m[3]), 10);
      let day = p1;
      let mon = p2;
      let fmt = "DD_MM_YYYY";
      if (p2 > 12 && p1 >= 1 && p1 <= 12) {
        mon = p1;
        day = p2;
        fmt = "MM_DD_YYYY";
      }
      addMatch(m.index, m.index + m[0].length, buildNormalizedDate(year, mon, day, {
        monthOnly: false, useZeroDayPlaceholder, rawMatch: m[0], format: fmt
      }));
    }

    const re3Part2 = new RegExp(`\\b(${N2_STRICT})([./-])(${N2_STRICT})\\2(${N2_STRICT})\\b`, "g");
    while ((m = re3Part2.exec(text)) !== null) {
      const a = parseInt(fixOcrNumericToken(m[1]), 10);
      const b = parseInt(fixOcrNumericToken(m[3]), 10);
      const c = parseInt(fixOcrNumericToken(m[4]), 10);
      let norm = null;
      const aIsYear = a >= 20 && a <= 50;
      const cIsYear = c >= 20 && c <= 50;
      let preferYmd = false;
      if (aIsYear && !cIsYear) preferYmd = true;
      else if (cIsYear && !aIsYear) preferYmd = false;
      else if (aIsYear && cIsYear) {
        if (a > 31) preferYmd = true;
        else if (c > 31) preferYmd = false;
        else preferYmd = a <= c;
      }

      if (preferYmd && aIsYear && b >= 1 && b <= 12 && c >= 1 && c <= 31) {
        norm = buildNormalizedDate(expandTwoDigitYear(a), b, c, {
          monthOnly: false, useZeroDayPlaceholder, rawMatch: m[0], format: "YY_MM_DD"
        });
      } else if (cIsYear) {
        let day = a;
        let mon = b;
        let fmt = "DD_MM_YY";
        if (b > 12 && a >= 1 && a <= 12) {
          mon = a;
          day = b;
          fmt = "MM_DD_YY";
        }
        norm = buildNormalizedDate(expandTwoDigitYear(c), mon, day, {
          monthOnly: false, useZeroDayPlaceholder, rawMatch: m[0], format: fmt
        });
      }
      if (norm) addMatch(m.index, m.index + m[0].length, norm);
    }
  }

  // 6) Category A (Separated Month + Year)
  {
    const reYm4 = new RegExp(`\\b(${N4_YEAR})${SEP}(${N2})\\b`, "g");
    let m;
    while ((m = reYm4.exec(text)) !== null) {
      const year = parseInt(fixOcrNumericToken(m[1]), 10);
      const mon = parseInt(fixOcrNumericToken(m[2]), 10);
      addMatch(m.index, m.index + m[0].length, buildNormalizedDate(year, mon, 0, {
        monthOnly: true, useZeroDayPlaceholder, rawMatch: m[0], format: "YYYY_MM"
      }));
    }

    const reMy4 = new RegExp(`\\b(${N2})${SEP}(${N4_YEAR})\\b`, "g");
    while ((m = reMy4.exec(text)) !== null) {
      const mon = parseInt(fixOcrNumericToken(m[1]), 10);
      const year = parseInt(fixOcrNumericToken(m[2]), 10);
      addMatch(m.index, m.index + m[0].length, buildNormalizedDate(year, mon, 0, {
        monthOnly: true, useZeroDayPlaceholder, rawMatch: m[0], format: "MM_YYYY"
      }));
    }

    const reMy2 = new RegExp(`\\b(${N2})[./-](${N2_STRICT})\\b`, "g");
    while ((m = reMy2.exec(text)) !== null) {
      const a = parseInt(fixOcrNumericToken(m[1]), 10);
      const b = parseInt(fixOcrNumericToken(m[2]), 10);
      let norm = null;
      if (a > 12 && a <= 50 && b >= 1 && b <= 12) {
        norm = buildNormalizedDate(expandTwoDigitYear(a), b, 0, {
          monthOnly: true, useZeroDayPlaceholder, rawMatch: m[0], format: "YY_MM"
        });
      } else if (a >= 1 && a <= 12 && b >= 20 && b <= 50) {
        norm = buildNormalizedDate(expandTwoDigitYear(b), a, 0, {
          monthOnly: true, useZeroDayPlaceholder, rawMatch: m[0], format: "MM_YY"
        });
      }
      if (norm) addMatch(m.index, m.index + m[0].length, norm);
    }
  }

  // 7) Unseparated 8, 6, and anchored 4-digit dates
  {
    const re8 = /\b([0-9ODQIl|ZSGB]{8})\b/g;
    let m;
    while ((m = re8.exec(text)) !== null) {
      const d = fixOcrNumericToken(m[1]);
      if (!/^\d{8}$/.test(d)) continue;
      if (d.startsWith("20")) {
        const y = parseInt(d.slice(0, 4), 10);
        const mo = parseInt(d.slice(4, 6), 10);
        const dy = parseInt(d.slice(6, 8), 10);
        addMatch(m.index, m.index + m[0].length, buildNormalizedDate(y, mo, dy, {
          monthOnly: dy === 0, useZeroDayPlaceholder, rawMatch: m[0], format: "YYYYMMDD"
        }));
      } else if (d.slice(4, 6) === "20") {
        const dy = parseInt(d.slice(0, 2), 10);
        const mo = parseInt(d.slice(2, 4), 10);
        const y = parseInt(d.slice(4, 8), 10);
        addMatch(m.index, m.index + m[0].length, buildNormalizedDate(y, mo, dy, {
          monthOnly: dy === 0, useZeroDayPlaceholder, rawMatch: m[0], format: "DDMMYYYY"
        }));
      }
    }

    const re6 = /\b([0-9ODQIl|ZSGB]{6})\b/g;
    while ((m = re6.exec(text)) !== null) {
      const d = fixOcrNumericToken(m[1]);
      if (!/^\d{6}$/.test(d)) continue;
      let norm = null;
      if (d.startsWith("20")) {
        const y = parseInt(d.slice(0, 4), 10);
        const mo = parseInt(d.slice(4, 6), 10);
        if (y >= 2020 && y <= 2050 && mo >= 1 && mo <= 12) {
          norm = buildNormalizedDate(y, mo, 0, {
            monthOnly: true, useZeroDayPlaceholder, rawMatch: m[0], format: "YYYYMM"
          });
        }
      } else if (d.slice(2, 4) === "20") {
        const mo = parseInt(d.slice(0, 2), 10);
        const y = parseInt(d.slice(2, 6), 10);
        if (y >= 2020 && y <= 2050 && mo >= 1 && mo <= 12) {
          norm = buildNormalizedDate(y, mo, 0, {
            monthOnly: true, useZeroDayPlaceholder, rawMatch: m[0], format: "MMYYYY"
          });
        }
      } else {
        const yy = parseInt(d.slice(0, 2), 10);
        const mo = parseInt(d.slice(2, 4), 10);
        const dy = parseInt(d.slice(4, 6), 10);
        if (yy >= 20 && yy <= 50 && mo >= 1 && mo <= 12 && (dy === 0 || (dy >= 1 && dy <= 31))) {
          norm = buildNormalizedDate(expandTwoDigitYear(yy), mo, dy, {
            monthOnly: dy === 0, useZeroDayPlaceholder, rawMatch: m[0], format: "YYMMDD"
          });
        }
      }
      if (norm) addMatch(m.index, m.index + m[0].length, norm);
    }

    if (allowUnanchoredShort4) {
      const re4 = /\b([0-9ODQIl|ZSGB]{4})\b/g;
      while ((m = re4.exec(text)) !== null) {
        const d = fixOcrNumericToken(m[1]);
        if (!/^\d{4}$/.test(d)) continue;
        const p1 = parseInt(d.slice(0, 2), 10);
        const p2 = parseInt(d.slice(2, 4), 10);
        let norm = null;
        if (p1 >= 1 && p1 <= 12 && p2 >= 24 && p2 <= 50) {
          norm = buildNormalizedDate(expandTwoDigitYear(p2), p1, 0, {
            monthOnly: true, useZeroDayPlaceholder, rawMatch: m[0], format: "MMYY"
          });
        } else if (p1 >= 24 && p1 <= 50 && p2 >= 1 && p2 <= 12) {
          norm = buildNormalizedDate(expandTwoDigitYear(p1), p2, 0, {
            monthOnly: true, useZeroDayPlaceholder, rawMatch: m[0], format: "YYMM"
          });
        }
        if (norm) addMatch(m.index, m.index + m[0].length, norm);
      }
    }
  }

  results.sort((a, b) => a.start - b.start);
  return results;
}

/* ==========================================================================
   ANCHOR DEFINITIONS (LOT / EXP / MFG / SN)
   ========================================================================== */

function normalizeIsoLotArtifacts(line) {
  return String(line || "")
    .replace(/(^|\s)[|\[({I1l]\s*(?:L[O0]T|[1I]OT)\s*[|\])}I1l](?=\s|:|\.|\/|-|#|$)/gi, "$1LOT")
    .replace(/(^|\s)[\[(]?\s*(?:L[O0]T|L0T)\s*[\])]?(?=\s|:|\.|\/|-|#|$)/gi, "$1LOT")
    .replace(/(^|\s)8ATCH(?=\s|:|\.|\/|-|#|$)/gi, "$1BATCH");
}

const OPT_ANCHOR_SUFFIX = `(?:\\s*(?:NO\\.?|NR\\.?|N[°O]\\.?|NUMBER|CODE|#))?\\s*[:.\\/#-]*\\s*`;

const LOT_MULTI_KEYWORDS = [
  "BATCH NUMBER", "BATCH CODE", "BATCH NO", "BATCH NR", "BATCH",
  "LOT NUMBER", "LOT CODE", "LOT NO", "LOT NR", "LOT",
  "CONTROL NO", "CONTROL",
  "N° DE LOT", "NO DE LOT", "NR SERII", "C\\. SARZE", "C\\.SARZE",
  "CH\\.-BEZ\\.?", "CH\\.-B\\.?", "GY\\.SZ\\.?",
  "CHARGE", "PARTIDA", "PARTI", "SERIJA", "SARZA", "LOTTO", "LOTE", "SATS", "ERA",
  "B\\.NO\\.?", "BNO", "B/N", "B\\.N\\.?", "B-N", "BN", "BT\\.?",
  "產品批號", "生產批號", "製造批號", "藥品批號", "批號",
  "产品批号", "生产批号", "制造批号", "药品批号", "批号"
].sort((a, b) => b.length - a.length);

const EXP_MULTI_KEYWORDS = [
  "EXPIRATION DATE", "EXPIRATION", "EXPIRY DATE", "EXPIRY", "EXP\\.? DATE", "EXP",
  "DO NOT USE AFTER", "DISCARD AFTER", "VALID THROUGH", "VALID THRU", "VALID UNTIL",
  "BEST BEFORE", "USE BEFORE", "USE BY", "E\\.D\\.?", "ED", "EX",
  "A UTILISER AVANT", "PEREMPTION", "PER\\.?", "CADUCIDAD", "CAD\\.?",
  "VALIDADE", "VAL\\.?", "SCADENZA", "SCAD\\.?",
  "MINDESTENS HALTBAR BIS", "VERWENDBAR BIS", "VERW\\.? BIS", "MHD",
  "HOUDBAAR TOT", "UTG\\.? DAT\\.?", "ANV\\.? FORE", "KAYT\\.? VIIM\\.?",
  "TERMIN WAZNOSCI", "POUZITELNE DO", "DATUM EXSPIRACIE",
  "FELHASZNALHATO", "UPORABNO DO", "DATA EXPIRARII",
  "此日期或之前使用", "此日期前最佳", "有效日期", "有效期至", "有效期",
  "失效日期", "保存期限", "保质期至", "限用日期", "到期日"
].sort((a, b) => b.length - a.length);

const MFG_MULTI_KEYWORDS = [
  "MANUFACTURING DATE", "MANUFACTURED", "MANUF\\.?", "MAN\\.?",
  "PRODUCTION DATE", "PROD\\.?", "FABRIQUE LE", "FECHA DE FABRICACION",
  "DATA DI FABBRICAZIONE", "HERSTELLUNGSDATUM", "HERST\\.?",
  "MFG\\.? DATE", "MFD\\.? DATE", "MFG", "MFD", "MFT", "FABR\\.?", "FAB",
  "D\\.O\\.M\\.?", "DOM", "P\\.D\\.?", "PD",
  "製造日期", "生產日期", "出廠日期", "制造日期", "生产日期", "出厂日期",
  "製造(?!批[號号])", "生產(?!批[號号])", "制造(?!批[號号])", "生产(?!批[號号])"
].sort((a, b) => b.length - a.length);

const SN_MULTI_KEYWORDS = [
  "SERIAL NUMBER", "SERIAL NO", "SERIAL",
  "S\\.N\\.?", "S/N", "S-N", "SN",
  "序列號", "序號", "序列号", "序号"
].sort((a, b) => b.length - a.length);

const LOT_ANCHOR_RE = new RegExp(
  `(?:^|[\\s,;(\\[])(?:` +
    `\\(10\\)|` +
    `(?:${LOT_MULTI_KEYWORDS.join("|")})${OPT_ANCHOR_SUFFIX}|` +
    `(?:L|B)\\s*[:.]\\s*|` +
    `(?:L|B)(?=\\s+[A-Z0-9]*\\d[A-Z0-9\\-]{2,})` +
  `)`,
  "gi"
);

const EXP_ANCHOR_RE = new RegExp(
  `(?:^|[\\s,;(\\[])(?:` +
    `\\((?:17|7003)\\)|` +
    `[⏳⌛⧗⋈]|` +
    `(?:${EXP_MULTI_KEYWORDS.join("|")})${OPT_ANCHOR_SUFFIX}|` +
    `E\\s*[:.]\\s*` +
  `)`,
  "gi"
);

const MFG_ANCHOR_RE = new RegExp(
  `(?:^|[\\s,;(\\[])(?:` +
    `\\((?:11|13)\\)|` +
    `(?:${MFG_MULTI_KEYWORDS.join("|")})${OPT_ANCHOR_SUFFIX}|` +
    `M\\s*[:.]\\s*` +
  `)`,
  "gi"
);

const SN_ANCHOR_RE = new RegExp(
  `(?:^|[\\s,;(\\[])(?:` +
    `\\(21\\)|` +
    `(?:${SN_MULTI_KEYWORDS.join("|")})${OPT_ANCHOR_SUFFIX}` +
  `)`,
  "gi"
);

const HOURGLASS_MISREAD_PREFIX_RE = /(?:^|\s)([X8Z⋈])\s+(?=(?:\d|20|1[1-4]|R\d|[A-Z]{3}))/g;

const STOP_KEYWORD_RE = new RegExp(
  `\\b(?:EXP(?:IRY|IRATION)?|MFG|MFD|PROD|FAB|DOM|MHD|CAD|VAL|SCAD|SERIAL|S/?N|USE\\s+BY|BEST\\s+BEFORE|VALID\\s+(?:UNTIL|THRU)|\\(17\\)|\\(11\\)|\\(21\\)|\\(7003\\))\\b|(?:有效期|有效日期|此日期|製造|生產|制造|生产|序號|序列號|序列号)`,
  "i"
);

function findAnchorTags(line, type) {
  const regex =
    type === "LOT"
      ? LOT_ANCHOR_RE
      : type === "EXP"
        ? EXP_ANCHOR_RE
        : type === "MFG"
          ? MFG_ANCHOR_RE
          : SN_ANCHOR_RE;
  const re = new RegExp(regex.source, regex.flags);
  const hits = [];
  let m;
  while ((m = re.exec(line)) !== null) {
    let start = m.index;
    const lead = m[0][0];
    if (
      lead &&
      /[\s,;(\[]/.test(lead) &&
      !m[0].startsWith("(10)") &&
      !m[0].startsWith("(17)") &&
      !m[0].startsWith("(11)") &&
      !m[0].startsWith("(13)") &&
      !m[0].startsWith("(21)") &&
      !m[0].startsWith("(7003)")
    ) {
      start += 1;
    }
    const end = m.index + m[0].length;
    hits.push({
      type,
      start,
      end,
      text: line.slice(start, end).trim()
    });
  }
  return hits;
}

export function cleanBatchToken(raw) {
  let s = normalizeInputText(raw).trim();
  s = s.replace(/^[:.\-\/#()[\]|]+/, "").trim();
  const stopMatch = STOP_KEYWORD_RE.exec(s);
  if (stopMatch && stopMatch.index > 0) {
    s = s.slice(0, stopMatch.index).trim();
  }
  s = s.replace(/[:.,;()[\]|/\\-]+$/, "").trim();
  s = s.split(/\s{2,}|\t/)[0].trim();

  const parts = s.split(/\s+/).filter(Boolean);
  const kept = [];
  for (const p of parts) {
    const cleanP = p.replace(/^[^A-Z0-9]+|[^A-Z0-9-]+$/gi, "");
    if (!cleanP) continue;
    if (PHARMA_NOISE_WORDS.has(cleanP.toUpperCase())) break;
    if (findDateCandidates(cleanP, { allowUnanchoredShort4: false }).length > 0) break;
    if (kept.length >= 1 && /\d/.test(kept[0]) && kept[0].length >= 4) break;
    kept.push(cleanP);
    if (kept.join("").length >= 20) break;
  }

  let candidate = kept.join("").toUpperCase();
  candidate = candidate.replace(/^[^A-Z0-9]+|[^A-Z0-9]+$/g, "");
  if (candidate.length < 2) return "";
  if (candidate.length > 20) candidate = candidate.slice(0, 20);
  if (PHARMA_NOISE_WORDS.has(candidate)) return "";
  if (!/^[A-Z0-9\-/._]{2,20}$/.test(candidate)) return "";
  return candidate;
}

function cleanSerialToken(raw) {
  const s = normalizeInputText(raw).trim().replace(/^[:.\-\/#()[\]|]+/, "").trim();
  const tok = s.split(/[\s,;]+/)[0] || "";
  return tok.replace(/[^A-Z0-9\-/._]/gi, "").toUpperCase().slice(0, 24);
}

/**
 * Reconstruct visual horizontal lines from Tesseract word bounding boxes.
 * Groups words with overlapping vertical centers (e.g. wide-gap left label + right value).
 */
export function reconstructLinesFromWords(words) {
  if (!Array.isArray(words) || words.length === 0) return [];

  const items = words
    .filter((w) => w && w.text && w.text.trim() && w.bbox)
    .map((w) => {
      const x0 = Number(w.bbox.x0) || 0;
      const y0 = Number(w.bbox.y0) || 0;
      const x1 = Number(w.bbox.x1) || x0 + 1;
      const y1 = Number(w.bbox.y1) || y0 + 1;
      return {
        text: normalizeInputText(w.text).trim(),
        x0,
        y0,
        x1,
        y1,
        h: Math.max(1, y1 - y0),
        cy: (y0 + y1) / 2
      };
    })
    .filter((w) => w.text.length > 0);

  if (items.length === 0) return [];
  items.sort((a, b) => a.cy - b.cy || a.x0 - b.x0);

  const rows = [];
  for (const item of items) {
    let bestRow = null;
    let bestDist = Infinity;
    for (const row of rows) {
      const tol = 0.65 * Math.max(row.avgH, item.h);
      const dist = Math.abs(item.cy - row.avgCy);
      if (dist <= tol && dist < bestDist) {
        bestDist = dist;
        bestRow = row;
      }
    }
    if (bestRow) {
      bestRow.words.push(item);
      const n = bestRow.words.length;
      bestRow.avgCy = bestRow.words.reduce((s, w) => s + w.cy, 0) / n;
      bestRow.avgH = bestRow.words.reduce((s, w) => s + w.h, 0) / n;
    } else {
      rows.push({ words: [item], avgCy: item.cy, avgH: item.h });
    }
  }

  rows.sort((a, b) => a.avgCy - b.avgCy);
  return rows
    .map((row) => {
      row.words.sort((a, b) => a.x0 - b.x0);
      return normalizeIsoLotArtifacts(row.words.map((w) => w.text).join(" ").trim());
    })
    .filter(Boolean);
}

/**
 * Find the word bbox in Tesseract words[] matching the extracted lot string.
 */
export function findLotWordBbox(words, lot) {
  if (!Array.isArray(words) || !lot) return null;
  const target = lot.toUpperCase();

  let best = null;
  let bestScore = -1;

  for (const w of words) {
    if (!w || !w.text || !w.bbox) continue;
    const normWord = normalizeInputText(w.text).toUpperCase().replace(/[^A-Z0-9\-/._]/g, "");
    if (!normWord) continue;
    if (normWord === target) {
      return { ...w.bbox };
    }
    if (normWord.includes(target) || (target.length >= 4 && target.includes(normWord) && normWord.length >= 4)) {
      const score = normWord.length;
      if (score > bestScore) {
        bestScore = score;
        best = { ...w.bbox };
      }
    }
  }
  return best;
}

function extractGs1Hri(text, options) {
  const { useZeroDayPlaceholder = false } = options;
  let gtinFound = "";
  let expDate = null;
  let mfgIgnored = "";
  let snIgnored = "";
  let lot = "";

  const gtinM = text.match(/\(01\)\s*(\d{12,14})/);
  if (gtinM) gtinFound = gtinM[1];

  const mfgM = text.match(/\(11\)\s*(\d{6})/);
  if (mfgM) {
    const d = parseSingleDate(mfgM[1], { useZeroDayPlaceholder });
    mfgIgnored = d ? d.display : mfgM[1];
  }

  const snM = text.match(/\(21\)\s*([A-Z0-9\-/._]{2,24})(?=\s*\(|\s|$)/i);
  if (snM) snIgnored = cleanSerialToken(snM[1]);

  const expM = text.match(/\((?:17|7003)\)\s*(\d{6,10})/);
  if (expM) {
    const six = expM[1].slice(0, 6);
    expDate = parseSingleDate(six, { useZeroDayPlaceholder });
  }

  const lotM = text.match(/\(10\)\s*([A-Z0-9\-/._]{2,20})(?=\s*\(|\s|$)/i);
  if (lotM) {
    lot = cleanBatchToken(lotM[1]);
  }

  return { gtinFound, expDate, mfgIgnored, snIgnored, lot };
}

export function parsePharmaceuticalOcr(rawInput, options = {}) {
  const {
    useZeroDayPlaceholder = false,
    words = null
  } = options;

  const normalized = normalizeInputText(rawInput);
  const textLines = normalized.split(/\r?\n/).map((l) => normalizeIsoLotArtifacts(l.trim())).filter(Boolean);
  const bboxLines = reconstructLinesFromWords(words);

  const rawLines = [];
  const seenLines = new Set();
  for (const line of [...bboxLines, ...textLines]) {
    if (!seenLines.has(line)) {
      seenLines.add(line);
      rawLines.push(line);
    }
  }

  let lot = "";
  let expDate = null;
  let expirySource = "";
  let mfgIgnored = "";
  let snIgnored = "";
  let gtinFound = "";
  let layoutDetected = "NONE";

  // Stage 0: GS1 HRI explicit (01)/(11)/(17)/(21)/(10)
  const gs1 = extractGs1Hri(normalized, { useZeroDayPlaceholder });
  if (gs1.gtinFound) gtinFound = gs1.gtinFound;
  if (gs1.mfgIgnored) mfgIgnored = gs1.mfgIgnored;
  if (gs1.snIgnored) snIgnored = gs1.snIgnored;
  if (gs1.expDate) {
    expDate = gs1.expDate;
    expirySource = "GS1 (17)";
    layoutDetected = "GS1_HRI";
  }
  if (gs1.lot) {
    lot = gs1.lot;
    layoutDetected = "GS1_HRI";
  }

  // Stage 1: Combined slash/header lines
  if (!lot || !expDate) {
    for (const line of rawLines) {
      const lotHits = findAnchorTags(line, "LOT");
      const expHits = findAnchorTags(line, "EXP");
      const mfgHits = findAnchorTags(line, "MFG");

      if (lotHits.length > 0 && expHits.length > 0) {
        const allHits = [...lotHits, ...expHits, ...mfgHits].sort((a, b) => a.start - b.start);
        const lastAnchor = allHits[allHits.length - 1];
        const firstAnchor = allHits[0];
        const headerSpan = line.slice(firstAnchor.start, lastAnchor.end);
        const tail = line.slice(lastAnchor.end).trim();
        const between01 = line.slice(allHits[0].end, allHits[1].start).replace(/[/:\s|,-]+/g, "");

        if (!between01 && tail && tail.includes("/")) {
          const valParts = tail.split("/").map((p) => p.trim()).filter(Boolean);
          if (valParts.length >= allHits.length) {
            for (let i = 0; i < allHits.length; i++) {
              const tag = allHits[i];
              const val = valParts[i];
              if (tag.type === "LOT" && !lot) {
                const candidate = cleanBatchToken(val);
                if (candidate && findDateCandidates(candidate).length === 0) {
                  lot = candidate;
                  layoutDetected = "COMBINED_SLASH";
                }
              } else if (tag.type === "EXP" && !expDate) {
                const remainder = valParts.slice(i).join("/");
                const d = parseSingleDate(remainder, { allowUnanchoredShort4: true, useZeroDayPlaceholder });
                if (d) {
                  expDate = d;
                  expirySource = tag.text || "EXP";
                  layoutDetected = "COMBINED_SLASH";
                }
              } else if (tag.type === "MFG" && !mfgIgnored) {
                const remainder = valParts.slice(i).join("/");
                const d = parseSingleDate(remainder, { allowUnanchoredShort4: true, useZeroDayPlaceholder });
                if (d) mfgIgnored = d.display;
              }
            }
            if (!expDate) {
              const tailDates = findDateCandidates(tail, { allowUnanchoredShort4: true, useZeroDayPlaceholder });
              if (tailDates.length > 0) {
                expDate = tailDates[tailDates.length - 1];
                expirySource = headerSpan;
                layoutDetected = "COMBINED_SLASH";
              }
            }
            if (!lot) {
              for (const vp of valParts) {
                if (findDateCandidates(vp, { allowUnanchoredShort4: true }).length === 0) {
                  const cand = cleanBatchToken(vp);
                  if (cand) {
                    lot = cand;
                    layoutDetected = "COMBINED_SLASH";
                    break;
                  }
                }
              }
            }
          }
        }
      }
    }
  }

  // Stage 1.5: Vertical Column Block (e.g. 2-4 consecutive pure anchor lines followed by 2-4 value lines)
  if (!lot || !expDate) {
    for (let i = 0; i < rawLines.length; i++) {
      const anchorBlock = [];
      let j = i;
      while (j < rawLines.length) {
        const l = rawLines[j];
        const lHits = findAnchorTags(l, "LOT");
        const eHits = findAnchorTags(l, "EXP");
        const mHits = findAnchorTags(l, "MFG");
        const sHits = findAnchorTags(l, "SN");
        const all = [...lHits, ...eHits, ...mHits, ...sHits].sort((a, b) => a.start - b.start);
        if (all.length === 1) {
          const rem = l.slice(all[0].end).replace(/[:.\-\/#\s]+/g, "");
          if (!rem) {
            anchorBlock.push(all[0]);
            j++;
            continue;
          }
        }
        break;
      }

      if (anchorBlock.length >= 2 && j + anchorBlock.length <= rawLines.length) {
        let cleanVals = true;
        for (let k = 0; k < anchorBlock.length; k++) {
          const vl = rawLines[j + k];
          if (
            findAnchorTags(vl, "LOT").length > 0 ||
            findAnchorTags(vl, "EXP").length > 0 ||
            findAnchorTags(vl, "MFG").length > 0 ||
            findAnchorTags(vl, "SN").length > 0
          ) {
            cleanVals = false;
            break;
          }
        }
        if (cleanVals) {
          for (let k = 0; k < anchorBlock.length; k++) {
            const tag = anchorBlock[k];
            const valLine = rawLines[j + k];
            if (tag.type === "SN" && !snIgnored) {
              snIgnored = cleanSerialToken(valLine);
            } else if (tag.type === "MFG" && !mfgIgnored) {
              const d = parseSingleDate(valLine, { allowUnanchoredShort4: true, useZeroDayPlaceholder });
              if (d) mfgIgnored = d.display;
            } else if (tag.type === "EXP" && !expDate) {
              const d = parseSingleDate(valLine, { allowUnanchoredShort4: true, useZeroDayPlaceholder });
              if (d) {
                expDate = d;
                expirySource = tag.text || "EXP";
                layoutDetected = "VERTICAL_COLUMN_PAIR";
              }
            } else if (tag.type === "LOT" && !lot) {
              const cand = cleanBatchToken(valLine);
              if (cand && cand !== snIgnored && findDateCandidates(cand).length === 0) {
                lot = cand;
                layoutDetected = "VERTICAL_COLUMN_PAIR";
              }
            }
          }
          break;
        }
      }
    }
  }

  // Stage 2: Inline Same-Line (Layout 1), Stacked Vertical Pairs (Layout 2), Header-Over-Value (Layout 3)
  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    const lotHits = findAnchorTags(line, "LOT");
    const expHits = findAnchorTags(line, "EXP");
    const mfgHits = findAnchorTags(line, "MFG");
    const snHits = findAnchorTags(line, "SN");

    const allTags = [...lotHits, ...expHits, ...mfgHits, ...snHits].sort((a, b) => a.start - b.start);

    if (allTags.length > 0 && i + 1 < rawLines.length) {
      const hasInlineValues = allTags.some((t, idx) => {
        const nextStart = idx + 1 < allTags.length ? allTags[idx + 1].start : line.length;
        const seg = line.slice(t.end, nextStart).replace(/[:.\-\/#\s]+/g, "");
        return seg.length > 0;
      });

      if (!hasInlineValues) {
        const nextLine = rawLines[i + 1];
        const nextHasAnchors =
          findAnchorTags(nextLine, "LOT").length > 0 ||
          findAnchorTags(nextLine, "EXP").length > 0 ||
          findAnchorTags(nextLine, "MFG").length > 0 ||
          findAnchorTags(nextLine, "SN").length > 0;

        if (!nextHasAnchors) {
          const nextDates = findDateCandidates(nextLine, {
            allowUnanchoredShort4: expHits.length > 0,
            useZeroDayPlaceholder
          });

          let rem = nextLine;
          for (const d of [...nextDates].sort((a, b) => b.start - a.start)) {
            rem = rem.slice(0, d.start) + " " + rem.slice(d.end);
          }

          if (allTags.length >= 2) {
            if (layoutDetected === "NONE") layoutDetected = "HEADER_OVER_VALUE";
            const dateTags = allTags.filter((t) => t.type === "EXP" || t.type === "MFG");
            if (dateTags.length === nextDates.length && nextDates.length > 0) {
              dateTags.forEach((dt, idx) => {
                if (dt.type === "EXP" && !expDate) {
                  expDate = nextDates[idx];
                  expirySource = dt.text || "EXP";
                } else if (dt.type === "MFG" && !mfgIgnored) {
                  mfgIgnored = nextDates[idx].display;
                }
              });
            } else if (expHits.length > 0 && nextDates.length > 0 && !expDate) {
              expDate = nextDates[nextDates.length - 1];
              expirySource = expHits[0].text || "EXP";
              if (mfgHits.length > 0 && nextDates.length > 1 && !mfgIgnored) {
                mfgIgnored = nextDates[0].display;
              }
            }

            if (lotHits.length > 0 && !lot) {
              const cand = cleanBatchToken(rem);
              if (cand && cand !== snIgnored) lot = cand;
            }
          } else if (allTags.length === 1) {
            const singleTag = allTags[0];
            if (singleTag.type === "SN" && !snIgnored) {
              snIgnored = cleanSerialToken(nextLine);
            } else if (singleTag.type === "LOT" && !lot) {
              const cand = cleanBatchToken(rem);
              if (cand && cand !== snIgnored) {
                lot = cand;
                if (layoutDetected === "NONE") layoutDetected = "STACKED_HEADER";
              }
            } else if (singleTag.type === "EXP" && !expDate && nextDates.length > 0) {
              expDate = nextDates[0];
              expirySource = singleTag.text || "EXP";
              if (layoutDetected === "NONE") layoutDetected = "STACKED_HEADER";
            } else if (singleTag.type === "MFG" && !mfgIgnored && nextDates.length > 0) {
              mfgIgnored = nextDates[0].display;
            }
          }
          continue;
        }
      }
    }

    for (let tIdx = 0; tIdx < allTags.length; tIdx++) {
      const tag = allTags[tIdx];
      const segEnd = tIdx + 1 < allTags.length ? allTags[tIdx + 1].start : line.length;
      let seg = line.slice(tag.end, segEnd).trim();

      if (!seg && tIdx + 1 < allTags.length && allTags[tIdx + 1].type === tag.type) {
        continue;
      }

      if (tag.type === "SN") {
        const snVal = cleanSerialToken(seg);
        if (snVal && !snIgnored) snIgnored = snVal;
      } else if (tag.type === "MFG") {
        const d = parseSingleDate(seg, { allowUnanchoredShort4: true, useZeroDayPlaceholder });
        if (d && !mfgIgnored) mfgIgnored = d.display;
      } else if (tag.type === "EXP") {
        const d = parseSingleDate(seg, { allowUnanchoredShort4: true, useZeroDayPlaceholder });
        if (d && !expDate) {
          expDate = d;
          expirySource = tag.text || "EXP";
          if (layoutDetected === "NONE") {
            layoutDetected = allTags.length > 1 ? "INLINE_MULTI" : "STACKED_KEY_VALUE";
          }
        }
      } else if (tag.type === "LOT") {
        seg = seg.replace(/^\/\s*(?:批號|批号)\s*[:.\-#]?\s*/i, "");
        const cand = cleanBatchToken(seg);
        if (cand && cand !== snIgnored && !lot && findDateCandidates(cand).length === 0) {
          lot = cand;
          if (layoutDetected === "NONE") {
            layoutDetected = allTags.length > 1 ? "INLINE_MULTI" : "STACKED_KEY_VALUE";
          }
        }
      }
    }
  }

  // Stage 3: Hourglass / Unanchored Fallback Date Detection
  if (!expDate) {
    const candidateDates = [];
    for (const line of rawLines) {
      const hasMfg = findAnchorTags(line, "MFG").length > 0;
      const cleanedLine = line.replace(HOURGLASS_MISREAD_PREFIX_RE, " ");
      const datesInLine = findDateCandidates(cleanedLine, {
        allowUnanchoredShort4: false,
        useZeroDayPlaceholder
      });
      for (const d of datesInLine) {
        if (hasMfg) {
          if (!mfgIgnored) mfgIgnored = d.display;
        } else {
          candidateDates.push(d);
        }
      }
    }

    if (candidateDates.length === 1) {
      expDate = candidateDates[0];
      expirySource = "Unlabeled Date Fallback";
      if (layoutDetected === "NONE") layoutDetected = "UNLABELED_POSITIONAL";
    } else if (candidateDates.length >= 2) {
      candidateDates.sort((a, b) => a.sortValue - b.sortValue);
      if (!mfgIgnored) mfgIgnored = candidateDates[0].display;
      expDate = candidateDates[candidateDates.length - 1];
      expirySource = "Latest Date (vs MFG)";
      if (layoutDetected === "NONE") layoutDetected = "UNLABELED_POSITIONAL";
    }
  }

  // Stage 4: Unlabeled Positional Batch Fallback (skip MFG, SN, and GTINs)
  if (!lot) {
    const batchCandidates = [];
    for (const line of rawLines) {
      const hasMfg = findAnchorTags(line, "MFG").length > 0;
      const hasSn = findAnchorTags(line, "SN").length > 0;
      const hasExp = findAnchorTags(line, "EXP").length > 0;
      if ((hasMfg || hasSn) && !hasExp) continue;

      let rem = line;
      const datesInLine = findDateCandidates(line, { allowUnanchoredShort4: false, useZeroDayPlaceholder });
      for (const d of [...datesInLine].sort((a, b) => b.start - a.start)) {
        rem = rem.slice(0, d.start) + " " + rem.slice(d.end);
      }

      const tokens = rem.split(/[\s,;]+/).filter(Boolean);
      for (const tok of tokens) {
        const cleaned = cleanBatchToken(tok);
        if (!cleaned) continue;
        if (snIgnored && cleaned === snIgnored) continue;
        if (/^(?:19|20)\d{2}$/.test(cleaned)) continue;
        if (/^\d{11,14}$/.test(cleaned)) continue;
        const hasDigit = /\d/.test(cleaned);
        const hasLetter = /[A-Z]/.test(cleaned);
        if ((hasLetter && hasDigit && cleaned.length >= 4) || /^\d{5,10}$/.test(cleaned)) {
          batchCandidates.push({
            value: cleaned,
            score: (hasLetter && hasDigit ? 10 : 5) + Math.min(cleaned.length, 10)
          });
        }
      }
    }
    if (batchCandidates.length > 0) {
      batchCandidates.sort((a, b) => b.score - a.score);
      lot = batchCandidates[0].value;
      if (layoutDetected === "NONE") layoutDetected = "UNLABELED_POSITIONAL";
    }
  }

  const lotWordBbox = findLotWordBbox(words, lot);

  let confidence = "LOW";
  if (lot && expDate) {
    confidence = layoutDetected === "UNLABELED_POSITIONAL" ? "MEDIUM" : "HIGH";
  } else if (lot || expDate) {
    confidence = "PARTIAL";
  }

  return {
    lot: lot || "",
    lotWordBbox,
    lotAlternatives: [],
    expiryDisplay: expDate ? expDate.display : "",
    expiryYymmdd: expDate ? expDate.yymmdd : "",
    expiryIso: expDate ? expDate.iso : "",
    expirySource: expirySource || "",
    endOfMonthApplied: expDate ? expDate.endOfMonthApplied : false,
    mfgIgnored: mfgIgnored || "",
    snIgnored: snIgnored || "",
    gtinFound: gtinFound || "",
    confidence,
    layoutDetected,
    rawText: normalized
  };
}

const PharmaOcrParser = {
  normalizeInputText,
  fixOcrNumericToken,
  findDateCandidates,
  parseSingleDate,
  cleanBatchToken,
  reconstructLinesFromWords,
  findLotWordBbox,
  parsePharmaceuticalOcr
};

if (typeof window !== "undefined") {
  window.PharmaOcrParser = PharmaOcrParser;
}

export default PharmaOcrParser;
