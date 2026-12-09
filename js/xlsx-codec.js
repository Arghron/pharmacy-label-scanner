/**
 * Offline Excel (.xlsx) Export & Import Codec (Zero External Dependencies)
 */

export const ExcelXlsxCodec = (function () {
  const CRC_TABLE = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    CRC_TABLE[i] = c >>> 0;
  }

  function crc32(uint8) {
    let crc = 0xffffffff;
    for (let i = 0; i < uint8.length; i++) {
      crc = CRC_TABLE[(crc ^ uint8[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function escapeXml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");
  }

  function colIndexToLetter(idx) {
    let n = idx + 1;
    let s = "";
    while (n > 0) {
      const rem = (n - 1) % 26;
      s = String.fromCharCode(65 + rem) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  }

  function colLetterToIndex(letters) {
    let sum = 0;
    for (let i = 0; i < letters.length; i++) {
      sum = sum * 26 + (letters.charCodeAt(i) - 64);
    }
    return sum - 1;
  }

  function buildXlsxBlob(headers, rows2D) {
    const encoder = new TextEncoder();

    let sheetRowsXml = `<row r="1">`;
    headers.forEach((h, cIdx) => {
      const ref = `${colIndexToLetter(cIdx)}1`;
      sheetRowsXml += `<c r="${ref}" s="1" t="inlineStr"><is><t>${escapeXml(h)}</t></is></c>`;
    });
    sheetRowsXml += `</row>`;

    rows2D.forEach((rowArr, rIdx) => {
      const rowNum = rIdx + 2;
      sheetRowsXml += `<row r="${rowNum}">`;
      rowArr.forEach((val, cIdx) => {
        const ref = `${colIndexToLetter(cIdx)}${rowNum}`;
        sheetRowsXml += `<c r="${ref}" s="2" t="inlineStr"><is><t>${escapeXml(val)}</t></is></c>`;
      });
      sheetRowsXml += `</row>`;
    });

    const files = [
      {
        name: "[Content_Types].xml",
        data: encoder.encode(
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
            `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
            `<Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.relationships+xml"/>` +
            `<Default Extension="xml" ContentType="application/xml"/>` +
            `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
            `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
            `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
            `</Types>`
        )
      },
      {
        name: "_rels/.rels",
        data: encoder.encode(
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
            `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
            `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
            `</Relationships>`
        )
      },
      {
        name: "xl/workbook.xml",
        data: encoder.encode(
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
            `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
            `<sheets><sheet name="Minibox Database" sheetId="1" r:id="rId1"/></sheets>` +
            `</workbook>`
        )
      },
      {
        name: "xl/_rels/workbook.xml.rels",
        data: encoder.encode(
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
            `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
            `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
            `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
            `</Relationships>`
        )
      },
      {
        name: "xl/styles.xml",
        data: encoder.encode(
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
            `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
            `<fonts count="2">` +
            `<font><sz val="11"/><name val="Calibri"/></font>` +
            `<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>` +
            `</fonts>` +
            `<fills count="3">` +
            `<fill><patternFill patternType="none"/></fill>` +
            `<fill><patternFill patternType="gray125"/></fill>` +
            `<fill><patternFill patternType="solid"><fgColor rgb="FF0F172A"/></patternFill></fill>` +
            `</fills>` +
            `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
            `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
            `<cellXfs count="3">` +
            `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
            `<xf numFmtId="49" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyNumberFormat="1"/>` +
            `<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
            `</cellXfs>` +
            `</styleSheet>`
        )
      },
      {
        name: "xl/worksheets/sheet1.xml",
        data: encoder.encode(
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
            `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
            `<sheetData>${sheetRowsXml}</sheetData>` +
            `</worksheet>`
        )
      }
    ];

    const localParts = [];
    const centralParts = [];
    let offset = 0;

    const now = new Date();
    const dosTime =
      ((now.getHours() & 0x1f) << 11) |
      ((now.getMinutes() & 0x3f) << 5) |
      (Math.floor(now.getSeconds() / 2) & 0x1f);
    const dosDate =
      (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) |
      (((now.getMonth() + 1) & 0x0f) << 5) |
      (now.getDate() & 0x1f);

    files.forEach((file) => {
      const nameBytes = encoder.encode(file.name);
      const contentBytes = file.data;
      const checksum = crc32(contentBytes);

      const lfh = new Uint8Array(30 + nameBytes.length);
      const ldv = new DataView(lfh.buffer);
      ldv.setUint32(0, 0x04034b50, true);
      ldv.setUint16(4, 20, true);
      ldv.setUint16(6, 0x0800, true);
      ldv.setUint16(8, 0, true);
      ldv.setUint16(10, dosTime, true);
      ldv.setUint16(12, dosDate, true);
      ldv.setUint32(14, checksum, true);
      ldv.setUint32(18, contentBytes.length, true);
      ldv.setUint32(22, contentBytes.length, true);
      ldv.setUint16(26, nameBytes.length, true);
      ldv.setUint16(28, 0, true);
      lfh.set(nameBytes, 30);

      localParts.push(lfh, contentBytes);

      const cdh = new Uint8Array(46 + nameBytes.length);
      const cdv = new DataView(cdh.buffer);
      cdv.setUint32(0, 0x02014b50, true);
      cdv.setUint16(4, 20, true);
      cdv.setUint16(6, 20, true);
      cdv.setUint16(8, 0x0800, true);
      cdv.setUint16(10, 0, true);
      cdv.setUint16(12, dosTime, true);
      cdv.setUint16(14, dosDate, true);
      cdv.setUint32(16, checksum, true);
      cdv.setUint32(20, contentBytes.length, true);
      cdv.setUint32(24, contentBytes.length, true);
      cdv.setUint16(28, nameBytes.length, true);
      cdv.setUint16(30, 0, true);
      cdv.setUint16(32, 0, true);
      cdv.setUint16(34, 0, true);
      cdv.setUint16(36, 0, true);
      cdv.setUint32(38, 0, true);
      cdv.setUint32(42, offset, true);
      cdh.set(nameBytes, 46);

      centralParts.push(cdh);
      offset += lfh.length + contentBytes.length;
    });

    const centralDirSize = centralParts.reduce((s, p) => s + p.length, 0);
    const eocd = new Uint8Array(22);
    const edv = new DataView(eocd.buffer);
    edv.setUint32(0, 0x06054b50, true);
    edv.setUint16(4, 0, true);
    edv.setUint16(6, 0, true);
    edv.setUint16(8, files.length, true);
    edv.setUint16(10, files.length, true);
    edv.setUint32(12, centralDirSize, true);
    edv.setUint32(16, offset, true);
    edv.setUint16(20, 0, true);

    return new Blob([...localParts, ...centralParts, eocd], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    });
  }

  async function inflateRawBytes(compressedBytes) {
    if (typeof DecompressionStream === "undefined") {
      throw new Error("Browser does not support offline DecompressionStream for compressed .xlsx files.");
    }
    const ds = new DecompressionStream("deflate-raw");
    const writer = ds.writable.getWriter();
    writer.write(compressedBytes);
    writer.close();
    const resp = new Response(ds.readable);
    const buf = await resp.arrayBuffer();
    return new Uint8Array(buf);
  }

  async function parseXlsxFile(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    const dv = new DataView(arrayBuffer);

    let eocdOffset = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset === -1) {
      throw new Error("Invalid .xlsx file (ZIP directory not found).");
    }

    const totalEntries = dv.getUint16(eocdOffset + 10, true);
    const cdOffset = dv.getUint32(eocdOffset + 16, true);
    const decoder = new TextDecoder("utf-8");
    const entryMap = new Map();

    let ptr = cdOffset;
    for (let i = 0; i < totalEntries; i++) {
      if (dv.getUint32(ptr, true) !== 0x02014b50) break;
      const method = dv.getUint16(ptr + 10, true);
      const compSize = dv.getUint32(ptr + 20, true);
      const nameLen = dv.getUint16(ptr + 28, true);
      const extraLen = dv.getUint16(ptr + 30, true);
      const commentLen = dv.getUint16(ptr + 32, true);
      const localHeaderOffset = dv.getUint32(ptr + 42, true);

      const fileName = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
      ptr += 46 + nameLen + extraLen + commentLen;

      const lfhNameLen = dv.getUint16(localHeaderOffset + 26, true);
      const lfhExtraLen = dv.getUint16(localHeaderOffset + 28, true);
      const dataStart = localHeaderOffset + 30 + lfhNameLen + lfhExtraLen;
      const rawSlice = bytes.subarray(dataStart, dataStart + compSize);

      entryMap.set(fileName, { method, rawSlice });
    }

    async function readZipText(path) {
      const ent = entryMap.get(path);
      if (!ent) return null;
      if (ent.method === 0) return decoder.decode(ent.rawSlice);
      if (ent.method === 8) return decoder.decode(await inflateRawBytes(ent.rawSlice));
      throw new Error(`Unsupported ZIP compression method ${ent.method}`);
    }

    const sharedStrings = [];
    const sstXml = await readZipText("xl/sharedStrings.xml");
    if (sstXml) {
      const sstDoc = new DOMParser().parseFromString(sstXml, "application/xml");
      const siNodes = sstDoc.getElementsByTagName("si");
      for (let i = 0; i < siNodes.length; i++) {
        const tNodes = siNodes[i].getElementsByTagName("t");
        let text = "";
        for (let j = 0; j < tNodes.length; j++) text += tNodes[j].textContent || "";
        sharedStrings.push(text);
      }
    }

    let sheetPath = "xl/worksheets/sheet1.xml";
    if (!entryMap.has(sheetPath)) {
      for (const k of entryMap.keys()) {
        if (/^xl\/worksheets\/sheet\d+\.xml$/i.test(k)) {
          sheetPath = k;
          break;
        }
      }
    }
    const sheetXml = await readZipText(sheetPath);
    if (!sheetXml) throw new Error("Could not find worksheet XML inside .xlsx file.");

    const sheetDoc = new DOMParser().parseFromString(sheetXml, "application/xml");
    const rowNodes = sheetDoc.getElementsByTagName("row");
    const rows2D = [];

    for (let r = 0; r < rowNodes.length; r++) {
      const cNodes = rowNodes[r].getElementsByTagName("c");
      const rowArr = [];
      for (let c = 0; c < cNodes.length; c++) {
        const cellEl = cNodes[c];
        const refAttr = cellEl.getAttribute("r") || "";
        const colLetters = refAttr.replace(/\d+/g, "");
        const colIdx = colLetters ? colLetterToIndex(colLetters) : rowArr.length;
        const cellType = cellEl.getAttribute("t") || "";

        let cellText = "";
        if (cellType === "s") {
          const vEl = cellEl.getElementsByTagName("v")[0];
          const idx = vEl ? parseInt(vEl.textContent, 10) : -1;
          cellText = idx >= 0 && idx < sharedStrings.length ? sharedStrings[idx] : "";
        } else if (cellType === "inlineStr" || cellType === "str") {
          const tNodes = cellEl.getElementsByTagName("t");
          if (tNodes.length > 0) {
            for (let k = 0; k < tNodes.length; k++) cellText += tNodes[k].textContent || "";
          } else {
            const vEl = cellEl.getElementsByTagName("v")[0];
            cellText = vEl ? vEl.textContent || "" : "";
          }
        } else {
          const vEl = cellEl.getElementsByTagName("v")[0];
          cellText = vEl ? vEl.textContent || "" : "";
        }

        while (rowArr.length <= colIdx) rowArr.push("");
        rowArr[colIdx] = cellText.trim();
      }
      if (rowArr.some((v) => v !== "")) rows2D.push(rowArr);
    }

    return rows2D;
  }

  return { buildXlsxBlob, parseXlsxFile };
})();
