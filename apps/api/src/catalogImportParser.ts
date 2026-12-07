import zlib from 'node:zlib';
import type { CatalogItem, CatalogItemType } from '@vet360/shared-domain';

export interface ParsedImportRow {
  rowIndex: number;
  code?: string;
  name: string;
  itemType: CatalogItemType;
  quantity?: number;
  unit: string;
  purchasePriceNet?: number;
  salePriceNet?: number;
  vatRate: 0 | 12 | 21;
  supplierName?: string;
  batchNumber?: string;
  expirationDate?: string;
  effectiveDate?: string;
  matchedItemId?: string;
  matchedItemName?: string;
  matchedItemCode?: string;
  matchConfidence: 'exact' | 'fuzzy' | 'new';
}

export interface CatalogImportParseResult {
  format: 'xlsx' | 'csv' | 'pdf' | 'text';
  detectedSupplier?: string;
  detectedDocumentRef?: string;
  detectedDate?: string;
  extractedText?: string;
  rows: ParsedImportRow[];
}

function normText(v: string): string {
  return v
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function parseCzechNumber(raw: unknown): number | undefined {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : undefined;
  if (typeof raw !== 'string') return undefined;
  let cleaned = raw
    .replace(/Kč|CZK|EUR|%/gi, '')
    .replace(/\u00a0/g, ' ')
    .trim();
  if (!cleaned) return undefined;
  // Remove thousand spaces like "1 250,50"
  cleaned = cleaned.replace(/\s+/g, '');
  // Replace Czech decimal comma
  if (cleaned.includes(',') && !cleaned.includes('.')) {
    cleaned = cleaned.replace(',', '.');
  } else if (cleaned.includes(',') && cleaned.includes('.')) {
    // e.g. "1,250.50" or "1.250,50"
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  }
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : undefined;
}

function normalizeVatRate(raw: unknown, defaultType: CatalogItemType): 0 | 12 | 21 {
  const num = parseCzechNumber(raw);
  if (num === 0) return 0;
  if (num === 12 || num === 10 || num === 15) return 12;
  if (num === 21) return 21;
  return defaultType === 'MEDICATION' ? 12 : 21;
}

function normalizeItemType(raw: unknown, fallback: CatalogItemType): CatalogItemType {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  const s = normText(raw);
  if (s.includes('vyjezd') || s === 'visit_fee') return 'VISIT_FEE';
  if (s.includes('vykon') || s === 'procedure' || s.includes('sluzb')) return 'PROCEDURE';
  if (s.includes('leciv') || s.includes('lek') || s === 'medication') return 'MEDICATION';
  if (s.includes('mater') || s === 'material') return 'MATERIAL';
  if (s.includes('ostat') || s === 'other') return 'OTHER';
  return fallback;
}

function normalizeIsoDate(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const s = raw.trim();
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const cz = s.match(/(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})/);
  if (cz) {
    return `${cz[3]}-${cz[2].padStart(2, '0')}-${cz[1].padStart(2, '0')}`;
  }
  return undefined;
}

function parseDelimitedMatrix(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '').trim();
  if (!clean) return [];
  const sampleLines = clean.split(/\r?\n/).slice(0, 5);
  const countChar = (ch: string) =>
    sampleLines.reduce((sum, l) => sum + (l.split(ch).length - 1), 0);
  const semi = countChar(';');
  const tab = countChar('\t');
  const comma = countChar(',');
  const delimiter = tab >= semi && tab >= comma && tab > 0 ? '\t' : semi >= comma && semi > 0 ? ';' : comma > 0 ? ',' : '\t';

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"' && clean[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r') {
      // skip
    } else if (ch === '\n') {
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((c) => c.length > 0)) rows.push(row);
  return rows;
}

function decodeXmlEntities(xml: string): string {
  return xml
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(parseInt(dec, 10)))
    .replace(/&amp;/g, '&');
}

function colRefToIndex(ref: string): number {
  const letters = ref.replace(/[^A-Z]/gi, '').toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i++) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, col - 1);
}

export function extractXlsxZipEntries(buf: Buffer): Map<string, Buffer> {
  const files = new Map<string, Buffer>();
  // Locate End of Central Directory (0x06054b50)
  let eocdPos = -1;
  const minPos = Math.max(0, buf.length - 65560);
  for (let i = buf.length - 22; i >= minPos; i--) {
    if (
      buf[i] === 0x50 &&
      buf[i + 1] === 0x4b &&
      buf[i + 2] === 0x05 &&
      buf[i + 3] === 0x06
    ) {
      eocdPos = i;
      break;
    }
  }
  if (eocdPos === -1) {
    throw new Error('Neplatný formát souboru .xlsx (ZIP hlavička nenalezena).');
  }

  const cdOffset = buf.readUInt32LE(eocdPos + 16);
  const cdSize = buf.readUInt32LE(eocdPos + 12);
  let pos = cdOffset;
  const cdEnd = cdOffset + cdSize;

  while (pos + 46 <= cdEnd && pos + 46 <= buf.length) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) break;
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const fnameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const lfhOffset = buf.readUInt32LE(pos + 42);
    const fileName = buf.toString('utf8', pos + 46, pos + 46 + fnameLen);

    if (lfhOffset + 30 <= buf.length && buf.readUInt32LE(lfhOffset) === 0x04034b50) {
      const lfhFnameLen = buf.readUInt16LE(lfhOffset + 26);
      const lfhExtraLen = buf.readUInt16LE(lfhOffset + 28);
      const dataStart = lfhOffset + 30 + lfhFnameLen + lfhExtraLen;
      const compressed = buf.subarray(dataStart, dataStart + compSize);
      if (method === 0) {
        files.set(fileName, Buffer.from(compressed));
      } else if (method === 8) {
        files.set(fileName, zlib.inflateRawSync(compressed));
      }
    }
    pos += 46 + fnameLen + extraLen + commentLen;
  }

  return files;
}

export function parseXlsxBuffer(buf: Buffer): string[][] {
  const entries = extractXlsxZipEntries(buf);
  const sharedStringsXml = entries.get('xl/sharedStrings.xml')?.toString('utf8') ?? '';
  const sharedStrings: string[] = [];
  if (sharedStringsXml) {
    const siMatches = sharedStringsXml.matchAll(/<si[^>]*>([\s\S]*?)<\/si>/g);
    for (const m of siMatches) {
      const inner = m[1].replace(/<[^>]+>/g, '');
      sharedStrings.push(decodeXmlEntities(inner).trim());
    }
  }

  let sheetXml = entries.get('xl/worksheets/sheet1.xml')?.toString('utf8');
  if (!sheetXml) {
    for (const [k, v] of entries.entries()) {
      if (k.startsWith('xl/worksheets/sheet') && k.endsWith('.xml')) {
        sheetXml = v.toString('utf8');
        break;
      }
    }
  }
  if (!sheetXml) {
    throw new Error('V souboru .xlsx nebyl nalezen žádný list tabulky.');
  }

  const matrix: string[][] = [];
  const rowMatches = sheetXml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g);
  for (const rMatch of rowMatches) {
    const rowArr: string[] = [];
    const cellMatches = rMatch[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g);
    for (const cMatch of cellMatches) {
      const attrs = cMatch[1];
      const body = cMatch[2];
      const refMatch = attrs.match(/\br="([A-Z]+\d+)"/i);
      const typeMatch = attrs.match(/\bt="([^"]+)"/i);
      const colIdx = refMatch ? colRefToIndex(refMatch[1]) : rowArr.length;
      const cType = typeMatch ? typeMatch[1] : '';

      let val = '';
      if (cType === 's') {
        const vMatch = body.match(/<v>([^<]*)<\/v>/);
        const sIdx = vMatch ? Number(vMatch[1]) : -1;
        val = Number.isInteger(sIdx) && sIdx >= 0 ? (sharedStrings[sIdx] ?? '') : '';
      } else if (cType === 'inlineStr') {
        const tInner = body.replace(/<[^>]+>/g, '');
        val = decodeXmlEntities(tInner).trim();
      } else {
        const vMatch = body.match(/<v>([^<]*)<\/v>/);
        val = vMatch ? decodeXmlEntities(vMatch[1]).trim() : '';
      }

      while (rowArr.length <= colIdx) rowArr.push('');
      rowArr[colIdx] = val;
    }
    if (rowArr.some((c) => c.length > 0)) matrix.push(rowArr);
  }
  return matrix;
}

function unescapePdfString(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '\\' && i + 1 < raw.length) {
      const next = raw[i + 1];
      if (next === 'n') {
        out += '\n';
        i++;
      } else if (next === 'r' || next === 't') {
        out += ' ';
        i++;
      } else if (next === '(' || next === ')' || next === '\\') {
        out += next;
        i++;
      } else if (/[0-7]/.test(next)) {
        const oct = raw.slice(i + 1, i + 4).match(/^[0-7]{1,3}/)?.[0] ?? '';
        if (oct) {
          out += String.fromCharCode(parseInt(oct, 8));
          i += oct.length;
        }
      } else {
        out += next;
        i++;
      }
    } else {
      out += ch;
    }
  }
  return out;
}

function decodePdfContentStream(content: string): string[] {
  const lines: string[] = [];
  const btBlocks = content.matchAll(/BT([\s\S]*?)ET/g);
  for (const blk of btBlocks) {
    const body = blk[1];
    let currentLine = '';
    const tokenRe = /(\((?:\\.|[^\\)])*\))\s*Tj|\[([\s\S]*?)\]\s*TJ|\bT\*|\bTd\b|\bTD\b/g;
    let m: RegExpExecArray | null;
    while ((m = tokenRe.exec(body)) !== null) {
      if (m[1]) {
        currentLine += unescapePdfString(m[1].slice(1, -1));
      } else if (m[2]) {
        const parts = m[2].matchAll(/\((?:\\.|[^\\)])*\)/g);
        for (const p of parts) {
          currentLine += unescapePdfString(p[0].slice(1, -1));
        }
      } else if (m[0] === 'T*' || m[0] === 'Td' || m[0] === 'TD') {
        if (currentLine.trim()) {
          lines.push(currentLine.trim());
          currentLine = '';
        }
      }
    }
    if (currentLine.trim()) lines.push(currentLine.trim());
  }
  return lines;
}

export function extractPdfTextLines(buf: Buffer): { lines: string[]; extractedText: string } {
  const latin = buf.toString('latin1');
  const allLines: string[] = [];

  const streamRe = /<<([\s\S]{0,600}?)>>\s*stream\r?\n([\s\S]*?)\r?\n?endstream/g;
  let match: RegExpExecArray | null;
  while ((match = streamRe.exec(latin)) !== null) {
    const dict = match[1];
    const startOffset = match.index + match[0].indexOf('stream') + 6;
    const rawStart =
      latin[startOffset] === '\r' && latin[startOffset + 1] === '\n'
        ? startOffset + 2
        : latin[startOffset] === '\n' || latin[startOffset] === '\r'
          ? startOffset + 1
          : startOffset;
    const endIdx = latin.indexOf('endstream', rawStart);
    if (endIdx === -1) continue;
    let streamBytes = buf.subarray(rawStart, endIdx);
    // Trim trailing CRLF before endstream
    while (
      streamBytes.length > 0 &&
      (streamBytes[streamBytes.length - 1] === 0x0a ||
        streamBytes[streamBytes.length - 1] === 0x0d)
    ) {
      streamBytes = streamBytes.subarray(0, streamBytes.length - 1);
    }

    let decodedText = '';
    if (dict.includes('/FlateDecode')) {
      try {
        decodedText = zlib.inflateSync(streamBytes).toString('utf8');
      } catch {
        try {
          decodedText = zlib.inflateRawSync(streamBytes).toString('utf8');
        } catch {
          decodedText = streamBytes.toString('latin1');
        }
      }
    } else {
      decodedText = streamBytes.toString('utf8');
    }

    const extracted = decodePdfContentStream(decodedText);
    allLines.push(...extracted);
  }

  // Fallback for plain BT..ET without stream wrapper
  if (allLines.length === 0) {
    allLines.push(...decodePdfContentStream(latin));
  }

  return { lines: allLines, extractedText: allLines.join('\n') };
}

function mapMatrixToRows(
  matrix: string[][],
  defaultType: CatalogItemType
): Omit<ParsedImportRow, 'matchedItemId' | 'matchedItemName' | 'matchedItemCode' | 'matchConfidence'>[] {
  if (matrix.length === 0) return [];

  const headerNorm = matrix[0].map((c) => normText(c));
  const looksLikeHeader = headerNorm.some(
    (h) =>
      h.includes('nazev') ||
      h.includes('poloz') ||
      h.includes('kod') ||
      h.includes('nakup') ||
      h.includes('cena') ||
      h.includes('mnoz') ||
      h.includes('name') ||
      h.includes('price')
  );

  const findCol = (preds: Array<(h: string) => boolean>, fallbackIdx = -1) => {
    if (!looksLikeHeader) return fallbackIdx;
    for (const pred of preds) {
      const idx = headerNorm.findIndex(pred);
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const looksLikeStock9 =
    !looksLikeHeader && matrix[0].length >= 9 && Boolean(normalizeIsoDate(matrix[0][4]));

  const colCode = findCol([(h) => h === 'kod' || h === 'code' || h.includes('kód') || h.startsWith('kod')], looksLikeHeader ? -1 : 0);
  const colName = findCol(
    [(h) => h.includes('nazev') || h.includes('poloz') || h.includes('priprav') || h === 'name' || h.includes('produkt')],
    looksLikeHeader ? -1 : 1
  );
  const colType = findCol(
    [(h) => h.includes('skup') || h.includes('kateg') || h === 'typ' || h.includes('type')],
    looksLikeStock9 ? 2 : -1
  );
  const colQty = findCol(
    [(h) => h.includes('mnoz') || h === 'ks' || h === 'qty' || h.includes('pocet')],
    looksLikeHeader ? -1 : looksLikeStock9 ? 5 : 2
  );
  const colUnit = findCol(
    [(h) => h.includes('jedn') || h === 'mj' || h === 'unit'],
    looksLikeHeader ? -1 : looksLikeStock9 ? 6 : 3
  );
  const colPurchase = findCol(
    [
      (h) => h.includes('nakup'),
      (h) => h.includes('poriz'),
      (h) => h.includes('cost'),
      (h) => h.includes('cena bez dph') || h === 'cena' || h.includes('cena/mj'),
    ],
    looksLikeHeader ? -1 : looksLikeStock9 ? 7 : 4
  );
  const colSale = findCol(
    [(h) => h.includes('prodej'), (h) => h.includes('sale')],
    looksLikeHeader ? -1 : looksLikeStock9 ? -1 : 5
  );
  const colVat = findCol(
    [(h) => h === 'dph' || h.includes('vat') || h.includes('sazba')],
    looksLikeHeader ? -1 : looksLikeStock9 ? 8 : 6
  );
  const colSupplier = findCol([(h) => h.includes('dodav') || h.includes('supplier')], -1);
  const colBatch = findCol([(h) => h.includes('sarz') || h.includes('batch')], looksLikeStock9 ? 3 : -1);
  const colExp = findCol(
    [(h) => h.includes('expir') || h === 'exp' || h.includes('pouzitel') || h.includes('spotreb')],
    looksLikeStock9 ? 4 : -1
  );
  const colDate = findCol([(h) => h.includes('datum') || h.includes('date')], -1);

  const startRow = looksLikeHeader ? 1 : 0;
  const out: Omit<
    ParsedImportRow,
    'matchedItemId' | 'matchedItemName' | 'matchedItemCode' | 'matchConfidence'
  >[] = [];

  for (let r = startRow; r < matrix.length; r++) {
    const cells = matrix[r];
    const nameRaw =
      colName >= 0
        ? cells[colName] ?? ''
        : cells.find((c, idx) => idx !== colCode && /[a-záčďéěíňóřšťúůýž]{2,}/i.test(c)) ?? '';
    const name = nameRaw.trim();
    if (!name) continue;

    const code = colCode >= 0 ? cells[colCode]?.trim() || undefined : undefined;
    const itemType =
      colType >= 0 ? normalizeItemType(cells[colType], defaultType) : defaultType;
    const quantity = colQty >= 0 ? parseCzechNumber(cells[colQty]) : undefined;
    const unit = (colUnit >= 0 ? cells[colUnit]?.trim() : '') || 'ks';
    const purchasePriceNet =
      colPurchase >= 0 ? parseCzechNumber(cells[colPurchase]) : undefined;
    const salePriceNet = colSale >= 0 ? parseCzechNumber(cells[colSale]) : undefined;
    const vatRate =
      colVat >= 0 ? normalizeVatRate(cells[colVat], itemType) : normalizeVatRate(undefined, itemType);
    const supplierName =
      colSupplier >= 0 ? cells[colSupplier]?.trim() || undefined : undefined;
    const batchNumber = colBatch >= 0 ? cells[colBatch]?.trim() || undefined : undefined;
    const expirationDate = colExp >= 0 ? normalizeIsoDate(cells[colExp]) : undefined;
    const effectiveDate = colDate >= 0 ? normalizeIsoDate(cells[colDate]) : undefined;

    out.push({
      rowIndex: r,
      code,
      name,
      itemType,
      quantity,
      unit,
      purchasePriceNet,
      salePriceNet,
      vatRate,
      supplierName,
      batchNumber,
      expirationDate,
      effectiveDate,
    });
  }

  return out;
}

function parseDeliveryNoteLines(
  lines: string[],
  defaultType: CatalogItemType
): {
  detectedSupplier?: string;
  detectedDocumentRef?: string;
  detectedDate?: string;
  rows: Omit<ParsedImportRow, 'matchedItemId' | 'matchedItemName' | 'matchedItemCode' | 'matchConfidence'>[];
} {
  let detectedSupplier: string | undefined;
  let detectedDocumentRef: string | undefined;
  let detectedDate: string | undefined;
  const rows: Omit<
    ParsedImportRow,
    'matchedItemId' | 'matchedItemName' | 'matchedItemCode' | 'matchConfidence'
  >[] = [];

  for (const line of lines) {
    if (!detectedDocumentRef) {
      const refM = line.match(/(?:dodac[ií]\s+list|faktura|doklad)\s*(?:[čc]\.?:?|number)?\s*[:#]?\s*([A-Z0-9-]{4,})/i);
      if (refM) detectedDocumentRef = refM[1].trim();
    }
    if (!detectedDate) {
      const dM = line.match(/(\d{4}-\d{2}-\d{2}|\d{1,2}\.\s*\d{1,2}\.\s*\d{4})/);
      if (dM) detectedDate = normalizeIsoDate(dM[1]);
    }
    if (!detectedSupplier) {
      const supM = line.match(/dodavatel\s*[:\-]\s*(.+)$/i);
      if (supM) detectedSupplier = supM[1].trim();
    }

    // Ignore clear header / total lines
    if (
      /^(dodac[ií] list|faktura|dodavatel|odb[eě]ratel|datum|celkem|sou[čc]et|k [uú]hrad[eě]|n[aá]zev|polo[žz]ka|i[čc]o|di[čc])/i.test(
        line.trim()
      )
    ) {
      continue;
    }

    // Check if delimited row inside PDF
    if (line.includes(';') || line.includes('\t')) {
      const mapped = mapMatrixToRows(parseDelimitedMatrix(line), defaultType);
      rows.push(...mapped);
      continue;
    }

    // Structured PDF text row: "<name>   <qty> <unit>   <unitPrice> [Kč]   [<vat>%]"
    const rowRe =
      /^(.+?)\s{2,}(\d+(?:[.,]\d+)?)\s*([a-záčďéěíňóřšťúůýž]+)?\s{2,}(\d+(?:[.,]\d+)?)\s*(?:Kč|CZK)?(?:\s+(\d{1,2})\s*%)?/i;
    const singleSpaceRe =
      /^([A-Za-zÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ][^|]*?)\s+(\d+(?:[.,]\d+)?)\s+(ks|ml|tbl|bal|l|g|kg|lah|amp)\s+(\d+(?:[.,]\d+)?)\s*(?:Kč|CZK)?(?:\s+(\d{1,2})\s*%)?/i;
    const m = line.match(rowRe) ?? line.match(singleSpaceRe);
    if (m) {
      const name = m[1].trim();
      const qty = parseCzechNumber(m[2]);
      const unit = (m[3] || 'ks').trim();
      const price = parseCzechNumber(m[4]);
      const vatRate = normalizeVatRate(m[5], defaultType);
      if (name.length >= 2 && price !== undefined) {
        rows.push({
          rowIndex: rows.length + 1,
          name,
          itemType: defaultType,
          quantity: qty,
          unit,
          purchasePriceNet: price,
          vatRate,
          effectiveDate: detectedDate,
          supplierName: detectedSupplier,
        });
      }
    }
  }

  return { detectedSupplier, detectedDocumentRef, detectedDate, rows };
}

function matchCatalogRow(
  row: Omit<ParsedImportRow, 'matchedItemId' | 'matchedItemName' | 'matchedItemCode' | 'matchConfidence'>,
  catalog: CatalogItem[]
): ParsedImportRow {
  const codeNorm = row.code ? normText(row.code) : '';
  const nameNorm = normText(row.name);

  if (codeNorm) {
    const byCode = catalog.find((c) => normText(c.code) === codeNorm);
    if (byCode) {
      return {
        ...row,
        itemType: byCode.itemType,
        matchedItemId: byCode.id,
        matchedItemName: byCode.name,
        matchedItemCode: byCode.code,
        matchConfidence: 'exact',
      };
    }
  }

  const exactName = catalog.find((c) => normText(c.name) === nameNorm);
  if (exactName) {
    return {
      ...row,
      code: row.code ?? exactName.code,
      itemType: exactName.itemType,
      matchedItemId: exactName.id,
      matchedItemName: exactName.name,
      matchedItemCode: exactName.code,
      matchConfidence: 'exact',
    };
  }

  const tokens = nameNorm.split(/\s+/).filter((t) => t.length >= 4);
  const fuzzy = catalog.find((c) => {
    const cn = normText(c.name);
    if (cn.includes(nameNorm) || nameNorm.includes(cn)) return true;
    return tokens.length > 0 && tokens.some((tok) => cn.includes(tok));
  });
  if (fuzzy) {
    return {
      ...row,
      matchedItemId: fuzzy.id,
      matchedItemName: fuzzy.name,
      matchedItemCode: fuzzy.code,
      matchConfidence: 'fuzzy',
    };
  }

  return { ...row, matchConfidence: 'new' };
}

export function parseCatalogImportInput(params: {
  fileName?: string;
  contentBase64?: string;
  rawText?: string;
  defaultItemType?: CatalogItemType;
  existingCatalog: CatalogItem[];
}): CatalogImportParseResult {
  const defaultType = params.defaultItemType ?? 'MEDICATION';
  const ext = (params.fileName ?? '').split('.').pop()?.toLowerCase() ?? '';

  if (params.contentBase64 && ext === 'xlsx') {
    const buf = Buffer.from(params.contentBase64, 'base64');
    const matrix = parseXlsxBuffer(buf);
    const mapped = mapMatrixToRows(matrix, defaultType);
    return {
      format: 'xlsx',
      rows: mapped.map((r) => matchCatalogRow(r, params.existingCatalog)),
    };
  }

  if (params.contentBase64 && ext === 'pdf') {
    const buf = Buffer.from(params.contentBase64, 'base64');
    const { lines, extractedText } = extractPdfTextLines(buf);
    const parsedPdf = parseDeliveryNoteLines(lines, defaultType);
    return {
      format: 'pdf',
      detectedSupplier: parsedPdf.detectedSupplier,
      detectedDocumentRef: parsedPdf.detectedDocumentRef,
      detectedDate: parsedPdf.detectedDate,
      extractedText,
      rows: parsedPdf.rows.map((r) => matchCatalogRow(r, params.existingCatalog)),
    };
  }

  const text = params.contentBase64
    ? Buffer.from(params.contentBase64, 'base64').toString('utf8')
    : params.rawText ?? '';

  // Check if pasted text is from a delivery note vs spreadsheet CSV/TSV
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const hasDelims = lines.some((l) => l.includes(';') || l.includes('\t') || l.split(',').length >= 3);

  if (hasDelims) {
    const matrix = parseDelimitedMatrix(text);
    const mapped = mapMatrixToRows(matrix, defaultType);
    return {
      format: ext === 'csv' || ext === 'tsv' ? 'csv' : 'text',
      rows: mapped.map((r) => matchCatalogRow(r, params.existingCatalog)),
    };
  }

  const parsedText = parseDeliveryNoteLines(lines, defaultType);
  return {
    format: 'text',
    detectedSupplier: parsedText.detectedSupplier,
    detectedDocumentRef: parsedText.detectedDocumentRef,
    detectedDate: parsedText.detectedDate,
    extractedText: text,
    rows: parsedText.rows.map((r) => matchCatalogRow(r, params.existingCatalog)),
  };
}
