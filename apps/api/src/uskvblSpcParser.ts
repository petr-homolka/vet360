import zlib from 'node:zlib';
import type { UskvblSpcSection } from '@vet360/shared-domain';

export interface ParsedSpcDocument {
  status: 'parsed' | 'external_only' | 'unavailable';
  note?: string;
  sections: UskvblSpcSection[];
  fullText?: string;
}

export function buildUskvblSpcUrl(
  spcId?: string | null,
  spcExtension?: string | null
): string | undefined {
  const id = (spcId ?? '').trim();
  const ext = (spcExtension ?? '').trim().replace(/^\./, '').toLowerCase();
  if (!id || !ext) return undefined;
  return `https://www.uskvbl.cz/attachments/spc/${id}.${ext}`;
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function extractZipEntry(buf: Buffer, entryName: string): Buffer | null {
  if (buf.length < 22) return null;
  let eocdOffset = -1;
  const minOffset = Math.max(0, buf.length - 65558);
  for (let i = buf.length - 22; i >= minOffset; i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) return null;

  const cdSize = buf.readUInt32LE(eocdOffset + 12);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  let pos = cdOffset;
  const cdEnd = cdOffset + cdSize;

  while (pos + 46 <= cdEnd && pos + 46 <= buf.length) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) break;
    const compMethod = buf.readUInt16LE(pos + 10);
    const compressedSize = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localHeaderOffset = buf.readUInt32LE(pos + 42);
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');

    if (name === entryName && localHeaderOffset + 30 <= buf.length) {
      if (buf.readUInt32LE(localHeaderOffset) !== 0x04034b50) return null;
      const localNameLen = buf.readUInt16LE(localHeaderOffset + 26);
      const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
      const rawSlice = buf.subarray(dataStart, dataStart + compressedSize);
      if (compMethod === 0) return rawSlice;
      if (compMethod === 8) return zlib.inflateRawSync(rawSlice);
      return null;
    }

    pos += 46 + nameLen + extraLen + commentLen;
  }

  return null;
}

export function extractDocxPlainText(buf: Buffer): string {
  const xmlBuf = extractZipEntry(buf, 'word/document.xml');
  if (!xmlBuf) return '';

  const xml = xmlBuf.toString('utf8');
  const rawText = xml
    .replace(/<w:tab\b[^>]*\/>/g, '\t')
    .replace(/<w:br\b[^>]*\/>/g, '\n')
    .replace(/<\/w:tr>/g, '\n')
    .replace(/<\/w:tc>/g, '\t')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<[^>]+>/g, '');

  return decodeXmlEntities(rawText)
    .replace(/\u00a0/g, ' ')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function unescapePdfLiteral(str: string): string {
  return str
    .replace(/\\([\\()])/g, '$1')
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\([0-7]{1,3})/g, (_m, oct: string) => String.fromCharCode(parseInt(oct, 8)));
}

function collectPdfTextOperators(streamText: string, out: string[]): void {
  const btBlocks = streamText.match(/BT[\s\S]*?ET/g) ?? [streamText];
  for (const block of btBlocks) {
    const tjMatches = block.match(/\((?:\\.|[^\\()])*\)\s*Tj/g) ?? [];
    for (const op of tjMatches) {
      const m = op.match(/\(((?:\\.|[^\\()])*)\)/);
      if (m) out.push(unescapePdfLiteral(m[1]));
    }
    const tjArrays = block.match(/\[[\s\S]*?\]\s*TJ/g) ?? [];
    for (const arr of tjArrays) {
      const inner = arr.match(/\((?:\\.|[^\\()])*\)/g) ?? [];
      if (inner.length > 0) {
        out.push(inner.map((s) => unescapePdfLiteral(s.slice(1, -1))).join(''));
      }
    }
  }
}

export function extractPdfPlainText(buf: Buffer): string {
  const latin1 = buf.toString('latin1');
  if (!latin1.includes('%PDF')) return '';

  const chunks: string[] = [];
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;
  let foundStream = false;

  while ((match = streamRegex.exec(latin1)) !== null) {
    foundStream = true;
    const rawBytes = Buffer.from(match[1], 'latin1');
    let decoded = match[1];
    try {
      decoded = zlib.inflateSync(rawBytes).toString('latin1');
    } catch {
      // Plain text stream
    }
    collectPdfTextOperators(decoded, chunks);
  }

  if (!foundStream) {
    collectPdfTextOperators(latin1, chunks);
  }

  const combined = chunks
    .join('\n')
    .replace(/\u00a0/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (combined.length < 200) return '';

  // Reject custom-encoded CID PDFs whose glyph indices produce binary garbage
  const letters = (combined.match(/[a-zA-ZáčďéěíňóřšťúůýžÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ0-9]/g) ?? []).length;
  if (letters / combined.length < 0.45) return '';

  return combined;
}

interface SectionRule {
  key: string;
  title: string;
  numPattern: RegExp;
}

const SECTION_RULES: SectionRule[] = [
  { key: 'composition', title: 'Složení (kvalitativní a kvantitativní)', numPattern: /^2\.?\s+/ },
  { key: 'species', title: 'Cílové druhy zvířat', numPattern: /^(?:3\.1|4\.1)\.?\s+/ },
  { key: 'indications', title: 'Indikace pro použití', numPattern: /^(?:3\.2|4\.2)\.?\s+/ },
  { key: 'contraindications', title: 'Kontraindikace', numPattern: /^(?:3\.3|4\.3)\.?\s+/ },
  { key: 'adverse', title: 'Nežádoucí účinky', numPattern: /^(?:3\.6|4\.6)\.?\s+/ },
  {
    key: 'dosage',
    title: 'Dávkování a způsob podání',
    numPattern: /^(?:3\.9|4\.9)\.?\s+/,
  },
  { key: 'withdrawal', title: 'Ochranné lhůty', numPattern: /^(?:3\.12|4\.11)\.?\s+/ },
  {
    key: 'storage',
    title: 'Doba použitelnosti a uchovávání',
    numPattern: /^(?:5\.3|5\.4|6\.3|6\.4)\.?\s+/,
  },
];

const ANY_QRD_HEADING_RE = /^(?:\d+(?:\.\d+)?)\.?\s+\S/;

export function parseCzechVetSpcSections(fullText: string): UskvblSpcSection[] {
  if (!fullText.trim()) return [];
  const lines = fullText.split('\n');

  interface Bucket {
    rule: SectionRule;
    lines: string[];
  }
  const buckets = new Map<string, Bucket>();
  let activeKey: string | null = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      if (activeKey) {
        const b = buckets.get(activeKey);
        if (b && b.lines[b.lines.length - 1] !== '') b.lines.push('');
      }
      continue;
    }

    const matchedRule = SECTION_RULES.find((r) => r.numPattern.test(line));
    if (matchedRule) {
      activeKey = matchedRule.key;
      if (!buckets.has(matchedRule.key)) {
        buckets.set(matchedRule.key, { rule: matchedRule, lines: [] });
      }
      // Strip the redundant heading title if only heading is on this line
      const withoutNum = line.replace(/^\d+(?:\.\d+)?\.?\s+/, '').trim();
      const lowerHeading = withoutNum.toLowerCase();
      const isPureHeading =
        lowerHeading.startsWith('kvalitativní') ||
        lowerHeading.startsWith('cílové druhy') ||
        lowerHeading.startsWith('indikace') ||
        lowerHeading.startsWith('kontraindikace') ||
        lowerHeading.startsWith('nežádoucí') ||
        lowerHeading.startsWith('dávkování') ||
        lowerHeading.startsWith('ochranné') ||
        lowerHeading.startsWith('doba použitelnosti') ||
        lowerHeading.startsWith('zvláštní opatření pro uchovávání');
      if (!isPureHeading && withoutNum) {
        buckets.get(matchedRule.key)!.lines.push(withoutNum);
      }
      continue;
    }

    // Stop collecting current section once another numbered heading starts
    if (ANY_QRD_HEADING_RE.test(line)) {
      activeKey = null;
      continue;
    }

    if (activeKey) {
      const b = buckets.get(activeKey)!;
      b.lines.push(line);
    }
  }

  const out: UskvblSpcSection[] = [];
  for (const rule of SECTION_RULES) {
    const b = buckets.get(rule.key);
    if (!b) continue;
    const content = b.lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
    if (content) {
      out.push({ key: rule.key, title: rule.title, content });
    }
  }
  return out;
}

export async function fetchAndParseUskvblSpc(
  spcUrl: string,
  spcExtension?: string
): Promise<ParsedSpcDocument> {
  const ext = (spcExtension ?? '').replace(/^\./, '').toLowerCase();
  if (ext === 'doc' || ext === 'rtf') {
    return {
      status: 'external_only',
      note: `Příbalový leták / SPC je v registru ÚSKVBL uložen ve formátu .${ext}. Otevřete originální soubor tlačítkem výše.`,
      sections: [],
    };
  }

  try {
    const res = await fetch(spcUrl, {
      redirect: 'follow',
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      return {
        status: 'unavailable',
        note: `Dokument SPC se nepodařilo stáhnout z ÚSKVBL (HTTP ${res.status}).`,
        sections: [],
      };
    }

    const buf = Buffer.from(await res.arrayBuffer());
    const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
    let fullText = '';

    if (ext === 'docx' || contentType.includes('wordprocessingml')) {
      fullText = extractDocxPlainText(buf);
    } else if (ext === 'pdf' || contentType.includes('pdf')) {
      fullText = extractPdfPlainText(buf);
      if (!fullText) {
        return {
          status: 'external_only',
          note: 'Oficiální SPC je ve formátu PDF s vlastní znakovou sadou – pro plné znění otevřete originální PDF dokument na ÚSKVBL.',
          sections: [],
        };
      }
    } else {
      return {
        status: 'external_only',
        note: `Formát SPC (${ext || contentType || 'neznámý'}) otevřete přímo jako externí dokument ÚSKVBL.`,
        sections: [],
      };
    }

    if (!fullText) {
      return {
        status: 'external_only',
        note: 'Text dokumentu SPC se nepodařilo automaticky extrahovat – otevřete originální soubor ÚSKVBL.',
        sections: [],
      };
    }

    const capped = fullText.length > 30000 ? `${fullText.slice(0, 30000)}\n…` : fullText;
    const sections = parseCzechVetSpcSections(capped);
    return {
      status: 'parsed',
      sections,
      fullText: capped,
    };
  } catch {
    return {
      status: 'unavailable',
      note: 'Dokument SPC se nepodařilo online načíst (offline režim nebo časový limit uskvbl.cz). Základní údaje z lokálního registru ÚSKVBL jsou dostupné níže.',
      sections: [],
    };
  }
}
