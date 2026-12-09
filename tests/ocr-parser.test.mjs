import test from "node:test";
import assert from "node:assert/strict";
import { parsePharmaceuticalOcr, findDateCandidates } from "../js/ocr-parser.js";

/* ==========================================================================
   1. ENGLISH & GLOBAL BATCH / LOT ANCHORS
   ========================================================================== */
test("EN Batch anchors: LOT, Lot No., B/N, B.NO, Batch Code, Control #, (10)", () => {
  const cases = [
    ["LOT: A12345  EXP: 08/2028", "A12345"],
    ["Lot No. HK9921\nExp. Date 12/2027", "HK9921"],
    ["B/N: BN-44810\nEXP 05/2029", "BN-44810"],
    ["B.NO. 778899\nEXP 11/2028", "778899"],
    ["Batch Number: XY2026Z\nUse by 30/06/2028", "XY2026Z"],
    ["Control # C88412\nValid until 2028-09", "C88412"],
    ["BT. 45K90\nEXP 01/2029", "45K90"],
    ["L: L9012\nE: 04/2028", "L9012"],
    ["B. B5521\nED 07/2028", "B5521"],
    ["(01)04895160300680(17)280831(10)G2408A", "G2408A"]
  ];
  for (const [raw, expectedLot] of cases) {
    const res = parsePharmaceuticalOcr(raw);
    assert.equal(res.lot, expectedLot, `Failed for: ${raw}`);
  }
});

/* ==========================================================================
   2. OCR CONFUSIONS & ISO 15223-1 [LOT] BORDER ARTIFACTS
   ========================================================================== */
test("ISO [LOT] border artifacts & OCR confusions: |LOT|, [LOT], ILOTI, 1LOT1, L0T, 8ATCH", () => {
  const cases = [
    ["|LOT| AB1234\nEXP 08/2028", "AB1234"],
    ["[LOT] XY9876\nEXP 09/2028", "XY9876"],
    ["ILOTI K45120\nEXP 10/2028", "K45120"],
    ["1LOT1 M33019\nEXP 11/2028", "M33019"],
    ["L0T: Z8812\nEXP 12/2028", "Z8812"],
    ["8ATCH No: Q7741\nEXP 03/2029", "Q7741"]
  ];
  for (const [raw, expectedLot] of cases) {
    const res = parsePharmaceuticalOcr(raw);
    assert.equal(res.lot, expectedLot, `Failed for ISO/OCR confusion: ${raw}`);
  }
});

/* ==========================================================================
   3. CHINESE (TRADITIONAL & SIMPLIFIED HK HA) & BILINGUAL HYBRIDS
   ========================================================================== */
test("Traditional & Simplified Chinese + Bilingual Hybrid anchors", () => {
  const cases = [
    ["批號：HK2408A\n有效日期：2028年08月31日", "HK2408A", "280831"],
    ["產品批號: P88210\n此日期前最佳: 2028/12", "P88210", "281231"],
    ["生产批号：CN99201\n保质期至：2029-05", "CN99201", "290531"],
    ["LOT / 批號: 4G821\nEXP / 有效期: 08/2028", "4G821", "280831"],
    ["Lot No. (批號) TW7741\nEXP / 此日期前最佳 10.2028", "TW7741", "281031"],
    ["製造批號: M4412\n此日期或之前使用: 15/07/2028", "M4412", "280715"],
    ["药品批号 S5512\n失效日期 2028.03", "S5512", "280331"]
  ];
  for (const [raw, expLot, expYymmdd] of cases) {
    const res = parsePharmaceuticalOcr(raw);
    assert.equal(res.lot, expLot, `Lot mismatch for: ${raw}`);
    assert.equal(res.expiryYymmdd, expYymmdd, `Expiry mismatch for: ${raw}`);
  }
});

/* ==========================================================================
   4. EUROPEAN QRD MULTILINGUAL ANCHORS (EMA APPENDIX IV)
   ========================================================================== */
test("European QRD multilingual anchors (DE, FR, ES, PT, IT, Nordic, Eastern EU)", () => {
  const cases = [
    ["Ch.-B.: DE99102\nVerwendbar bis: 08/2028", "DE99102", "280831"],
    ["Charge: CH4412\nMHD: 31.12.2028", "CH4412", "281231"],
    ["N° de lot: FR8812A\nPéremption: 09/2028", "FR8812A", "280930"],
    ["Lote: ES4501\nCaducidad: 10/2028", "ES4501", "281031"],
    ["Lotto: IT7721\nScad.: 06.2029", "IT7721", "290630"],
    ["Parti: DK1029\nUtg. dat.: 11-2028", "DK1029", "281130"],
    ["Sats: SE4491\nAnv. före: 2028-04", "SE4491", "280430"],
    ["Erä: FI2201\nKäyt. viim.: 02/2028", "FI2201", "280229"],
    ["Nr serii: PL9912\nTermin ważności: 05/2028", "PL9912", "280531"],
    ["Č. šarže: CZ5510\nPoužitelné do: 07/2028", "CZ5510", "280731"],
    ["Gy.sz.: HU3310\nFelhasználható: 03/2029", "HU3310", "290331"],
    ["Partida: RO1122\nData expirării: 01/2029", "RO1122", "290131"],
    ["Šarža: SK8821\nDátum exspirácie: 08/2028", "SK8821", "280831"],
    ["Serija: SI6641\nUporabno do: 12/2028", "SI6641", "281231"],
    ["Lote: PT4402\nValidade: 04/2029", "PT4402", "290430"]
  ];
  for (const [raw, expLot, expYymmdd] of cases) {
    const res = parsePharmaceuticalOcr(raw);
    assert.equal(res.lot, expLot, `QRD Lot failed for: ${raw}`);
    assert.equal(res.expiryYymmdd, expYymmdd, `QRD Expiry failed for: ${raw}`);
  }
});

/* ==========================================================================
   5. HOURGLASS SYMBOL MISREADS & MANUFACTURING DATE EXCLUSION
   ========================================================================== */
test("ISO hourglass symbol & misreads (⏳, X, 8, Z, ⋈) + MFG exclusion", () => {
  const res1 = parsePharmaceuticalOcr("MFG: 08/2025\nLOT: B2508\n⏳ 08/2028");
  assert.equal(res1.lot, "B2508");
  assert.equal(res1.expiryYymmdd, "280831");
  assert.equal(res1.mfgIgnored, "31/08/2025");

  const res2 = parsePharmaceuticalOcr("製造日期：2025年03月\n批號：TW9910\nX 03/2029");
  assert.equal(res2.lot, "TW9910");
  assert.equal(res2.expiryYymmdd, "290331");
  assert.equal(res2.mfgIgnored, "31/03/2025");

  const res3 = parsePharmaceuticalOcr("PROD 01.2025\nLOT A882\n⋈ 01.2028");
  assert.equal(res3.lot, "A882");
  assert.equal(res3.expiryYymmdd, "280131");

  const res4 = parsePharmaceuticalOcr("(11)250501(17)280531(10)GS1LOT99");
  assert.equal(res4.lot, "GS1LOT99");
  assert.equal(res4.expiryYymmdd, "280531");
  assert.equal(res4.mfgIgnored, "01/05/2025");
});

/* ==========================================================================
   6. ALL 5 SPATIAL LAYOUT PERMUTATIONS
   ========================================================================== */
test("Spatial Layout 1: Inline Same-Line", () => {
  const res = parsePharmaceuticalOcr("EXP 08/2028  LOT A12345");
  assert.equal(res.lot, "A12345");
  assert.equal(res.expiryYymmdd, "280831");
});

test("Spatial Layout 2: Stacked Vertical Pairs", () => {
  const res = parsePharmaceuticalOcr("LOT:  A12345\nEXP:  08/2028");
  assert.equal(res.lot, "A12345");
  assert.equal(res.expiryYymmdd, "280831");
});

test("Spatial Layout 3: Header-Over-Value Columns", () => {
  const res = parsePharmaceuticalOcr("LOT        EXP\nA12345     08/2028");
  assert.equal(res.lot, "A12345");
  assert.equal(res.expiryYymmdd, "280831");
});

test("Spatial Layout 4: Combined / Slash-Separated Values", () => {
  const res = parsePharmaceuticalOcr("LOT / EXP: A12345 / 08.2028");
  assert.equal(res.lot, "A12345");
  assert.equal(res.expiryYymmdd, "280831");
});

test("Spatial Layout 5: Unlabeled Positional Printing (Small Vials & Ampoules)", () => {
  const res = parsePharmaceuticalOcr("A12345\n08/2028");
  assert.equal(res.lot, "A12345");
  assert.equal(res.expiryYymmdd, "280831");

  // Unlabeled with 2 dates (earlier = MFG, later = EXP)
  const res2 = parsePharmaceuticalOcr("V77889\n05/2025\n05/2028");
  assert.equal(res2.lot, "V77889");
  assert.equal(res2.expiryYymmdd, "280531");
  assert.equal(res2.mfgIgnored, "31/05/2025");
});

/* ==========================================================================
   7. ALL 4 DATE FORMAT CATEGORIES (A, B, C, D) & GS1 NORMALIZATION
   ========================================================================== */
test("Category A: Month + Year Only + Leap Year End-of-Month & Unanchored 4-digit Guard", () => {
  const cases = [
    ["EXP 02/2028", "280229"], // Leap year Feb 29!
    ["EXP 02/2027", "270228"], // Non-leap year Feb 28!
    ["EXP 8/2028", "280831"],
    ["EXP 2028-08", "280831"],
    ["EXP 2028.08", "280831"],
    ["EXP 08-28", "280831"],
    ["EXP 28/08", "280831"],
    ["EXP 082028", "280831"],
    ["EXP 202808", "280831"],
    ["EXP 0828", "280831"],   // Anchored MMYY allowed
    ["EXP 2808", "280831"]    // Anchored YYMM allowed
  ];
  for (const [raw, expected] of cases) {
    const res = parsePharmaceuticalOcr(raw);
    assert.equal(res.expiryYymmdd, expected, `Category A failed for: ${raw}`);
  }

  // Unanchored 4-digit number must NOT be confused for a date (it could be a batch number!)
  const unanchored = findDateCandidates("0828", { allowUnanchoredShort4: false });
  assert.equal(unanchored.length, 0);

  // Optional 00 day placeholder mode
  const zeroDay = parsePharmaceuticalOcr("EXP 08/2028", { useZeroDayPlaceholder: true });
  assert.equal(zeroDay.expiryYymmdd, "280800");
});

test("Category B: Day + Month + Year (UK/EU, ISO, US FDA Disambiguation, Compact)", () => {
  const cases = [
    ["EXP 31/08/2028", "280831"],
    ["EXP 31.08.2028", "280831"],
    ["EXP 2028-08-31", "280831"],
    ["EXP 08/31/2028", "280831"], // US MM/DD/YYYY auto-disambiguated
    ["EXP 31/08/28", "280831"],
    ["EXP 28-08-31", "280831"],
    ["EXP 31082028", "280831"],
    ["EXP 20280831", "280831"],
    ["EXP 280831", "280831"]
  ];
  for (const [raw, expected] of cases) {
    const res = parsePharmaceuticalOcr(raw);
    assert.equal(res.expiryYymmdd, expected, `Category B failed for: ${raw}`);
  }
});

test("Category C: Alphanumeric / Multilingual Text Months & Chinese Characters", () => {
  const cases = [
    ["EXP AUG 2028", "280831"],
    ["EXP SEP. 2028", "280930"],
    ["EXP AUG28", "280831"],
    ["EXP 2028-AUG", "280831"],
    ["EXP 31-AUG-2028", "280831"],
    ["EXP 31AUG28", "280831"],
    ["EXP FEV 2028", "280229"],   // French Février (leap year)
    ["EXP AOÛT 2028", "280831"],  // French Août with diacritic
    ["EXP MÄR 2028", "280331"],   // German März
    ["EXP OKT 2028", "281031"],   // German Oktober
    ["EXP DEZ 2028", "281231"],   // German Dezember
    ["EXP ENE 2029", "290131"],   // Spanish Enero
    ["EXP GIU 2028", "280630"],   // Italian Giugno
    ["EXP 2028年08月", "280831"],
    ["EXP 2028年08月31日", "280831"]
  ];
  for (const [raw, expected] of cases) {
    const res = parsePharmaceuticalOcr(raw);
    assert.equal(res.expiryYymmdd, expected, `Category C failed for: ${raw}`);
  }
});

test("Category D: Taiwan ROC Year & Japanese Imperial Reiwa Era", () => {
  const cases = [
    ["批號：TW01\n有效期：117/08/31", "280831"],
    ["LOT T22\nEXP 117.08", "280831"],
    ["民國117年8月31日", "280831"],
    ["EXP R10.08", "280831"],
    ["使用期限 令和10年8月", "280831"]
  ];
  for (const [raw, expected] of cases) {
    const res = parsePharmaceuticalOcr(raw);
    assert.equal(res.expiryYymmdd, expected, `Category D failed for: ${raw}`);
  }
});

/* ==========================================================================
   8. TARGETED OCR DIGIT SUBSTITUTION WITHOUT CORRUPTING TEXT MONTHS OR BATCH
   ========================================================================== */
test("Targeted OCR character substitution inside numeric date tokens only", () => {
  // O -> 0, I/l -> 1, Z -> 2, S -> 5, G -> 6, B -> 8
  const res1 = parsePharmaceuticalOcr("LOT: B5G12Z\nEXP: OB/2O2B");
  assert.equal(res1.lot, "B5G12Z"); // Batch must NOT be turned into 856122!
  assert.equal(res1.expiryYymmdd, "280831");

  // Text month SEP / OCT / AGO must NOT be corrupted by S->5 or O->0!
  const res2 = parsePharmaceuticalOcr("LOT: S123\nEXP: SEP 2O2B");
  assert.equal(res2.lot, "S123");
  assert.equal(res2.expiryYymmdd, "280930");
});
