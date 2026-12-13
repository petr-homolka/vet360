import { SPECIES_TAXONOMY, type PatientCategory } from '@vet360/shared-domain';

export interface ParsedClientPatientImportRow {
  rowIndex: number;
  clientName: string;
  phone: string;
  email?: string;
  ico?: string;
  street?: string;
  city?: string;
  zip?: string;
  patientName?: string;
  speciesName: string;
  speciesCode: string;
  category: PatientCategory;
  isFoodProducing: boolean;
  breed?: string;
  microchip?: string;
  error?: string;
}

export interface ClientPatientCsvPreviewResult {
  delimiter: string;
  totalRows: number;
  validRows: number;
  rows: ParsedClientPatientImportRow[];
}

function stripDiacritics(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/** Quote-aware CSV record splitter supporting embedded newlines inside quotes. */
function splitCsvRecords(cleaned: string): string[] {
  const records: string[] = [];
  let cur = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (ch === '"') {
      if (inQuotes && cleaned[i + 1] === '"') {
        cur += '""';
        i++;
      } else {
        inQuotes = !inQuotes;
        cur += ch;
      }
    } else if (ch === '\n' && !inQuotes) {
      if (cur.trim().length > 0) records.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim().length > 0) records.push(cur);
  return records;
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function detectDelimiter(headerLine: string): string {
  const semi = (headerLine.match(/;/g) ?? []).length;
  const tab = (headerLine.match(/\t/g) ?? []).length;
  const comma = (headerLine.match(/,/g) ?? []).length;
  if (tab >= semi && tab >= comma && tab > 0) return '\t';
  if (semi >= comma) return ';';
  return ',';
}

interface SpeciesMeta {
  speciesName: string;
  speciesCode: string;
  category: PatientCategory;
  isFoodProducing: boolean;
  known: boolean;
}

function byTaxonomyCode(
  code: string,
  fallbackName: string,
  fallbackCat: PatientCategory,
  fallbackFood: boolean
): SpeciesMeta {
  const found = SPECIES_TAXONOMY.find((s) => s.code === code);
  if (found) {
    return {
      speciesName: found.czechName,
      speciesCode: found.code,
      category: found.category,
      isFoodProducing: found.defaultFoodProducing,
      known: true,
    };
  }
  return {
    speciesName: fallbackName,
    speciesCode: code,
    category: fallbackCat,
    isFoodProducing: fallbackFood,
    known: true,
  };
}

function inferSpeciesMeta(rawSpecies: string, hasPatientName: boolean): SpeciesMeta {
  const raw = rawSpecies.trim();
  const norm = stripDiacritics(raw);
  if (!norm) {
    return {
      speciesName: hasPatientName ? '' : '—',
      speciesCode: '',
      category: 'COMPANION',
      isFoodProducing: false,
      known: !hasPatientName,
    };
  }

  const exact = SPECIES_TAXONOMY.find(
    (s) =>
      stripDiacritics(s.czechName) === norm ||
      stripDiacritics(s.code) === norm ||
      stripDiacritics(s.czechName).startsWith(`${norm} `)
  );
  if (exact) {
    return {
      speciesName: exact.czechName,
      speciesCode: exact.code,
      category: exact.category,
      isFoodProducing: exact.defaultFoodProducing,
      known: true,
    };
  }

  if (/\b(pes|fena|pejs\w*|psi|sten[ea]\w*|stene)\b/.test(norm)) {
    return byTaxonomyCode('PES', 'Pes domácí', 'COMPANION', false);
  }
  if (/\b(kock\w*|kocour\w*|kot[ea]\w*)\b/.test(norm)) {
    return byTaxonomyCode('KOC', 'Kočka domácí', 'COMPANION', false);
  }
  if (/\b(kun|kon[ei]\w*|klisn\w*|hreb\w*|valach\w*|ponik\w*)\b/.test(norm)) {
    return byTaxonomyCode('KON', 'Kůň domácí', 'EQUINE', false);
  }
  if (/\b(skot\w*|krav\w*|byk\w*|tel[ea]\w*|jalovic\w*)\b/.test(norm)) {
    return byTaxonomyCode('SKO', 'Skot domácí', 'LIVESTOCK', true);
  }
  if (/\b(ovc\w*|beran\w*|jehn\w*)\b/.test(norm)) {
    return byTaxonomyCode('OVC', 'Ovce domácí', 'LIVESTOCK', true);
  }
  if (/\b(koz\w*|kozlik\w*|kuzl\w*)\b/.test(norm)) {
    return byTaxonomyCode('KOZ', 'Koza domácí', 'LIVESTOCK', true);
  }
  if (/\b(pras\w*|sel[ea]\w*|kanc\w*)\b/.test(norm)) {
    return byTaxonomyCode('PRA', 'Prase domácí', 'LIVESTOCK', true);
  }
  if (/\b(kralik\w*)\b/.test(norm)) {
    return byTaxonomyCode('KRA', 'Králík domácí', 'COMPANION', false);
  }
  if (/\b(morc\w*)\b/.test(norm)) {
    return byTaxonomyCode('MOR', 'Morče domácí', 'EXOTIC', false);
  }
  if (/\b(papousek\w*|andulk\w*|korel\w*|ptak\w*|plaz\w*|zelv\w*|gek\w*|had\w*|exot\w*)\b/.test(norm)) {
    return byTaxonomyCode('EXO', raw, 'EXOTIC', false);
  }
  if (/\b(jezek\w*|srn\w*|divok\w*|drav\w*)\b/.test(norm)) {
    return byTaxonomyCode('DIV', raw, 'WILDLIFE', false);
  }

  return {
    speciesName: raw,
    speciesCode: '',
    category: 'COMPANION',
    isFoodProducing: false,
    known: false,
  };
}

export function parseClientsPatientsCsv(rawInput: string): ClientPatientCsvPreviewResult {
  const cleaned = rawInput.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = splitCsvRecords(cleaned);

  if (lines.length < 2) {
    return { delimiter: ';', totalRows: 0, validRows: 0, rows: [] };
  }

  const delimiter = detectDelimiter(lines[0]);
  const headers = splitCsvLine(lines[0], delimiter).map(stripDiacritics);

  /** Iterate priority patterns outer-first so high-specificity headers win regardless of column order. */
  const usedCols = new Set<number>();
  const findCol = (patterns: RegExp[]): number => {
    for (const p of patterns) {
      const idx = headers.findIndex((h, i) => !usedCols.has(i) && p.test(h));
      if (idx >= 0) {
        usedCols.add(idx);
        return idx;
      }
    }
    return -1;
  };

  // Match species & specific metadata before generic name/patient columns
  const colSpecies = findCol([/^druh\b/, /druh zvirete/, /\bdruh\b/, /\bspecies\b/]);
  const colBreed = findCol([/\bplemeno\b/, /\brasa\b/, /\bbreed\b/]);
  const colChip = findCol([/\bcip\b/, /mikrocip/, /\bchip\b/, /znamka/]);
  const colPhone = findCol([/\btelefon\b/, /\bmobil\b/, /\btel\b/, /\bphone\b/]);
  const colEmail = findCol([/e-?mail/, /\bmail\b/]);
  const colIco = findCol([/^ico$/, /\bico\b/, /^ic$/]);
  const colStreet = findCol([/\bulice\b/, /\badresa\b/, /\bstreet\b/]);
  const colCity = findCol([/\bmesto\b/, /\bobec\b/, /\bcity\b/]);
  const colZip = findCol([/\bpsc\b/, /\bzip\b/]);
  const colPatient = findCol([/\bpacient\b/, /jmeno zvirete/, /\bzvire\b/, /\bpatient\b/, /\bpet\b/]);
  const colClient = findCol([/\bmajitel\b/, /\bklient\b/, /\bfirma\b/, /\bowner\b/, /\bclient\b/, /\bnazev\b/, /\bjmeno\b/]);

  const rows: ParsedClientPatientImportRow[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cells = splitCsvLine(lines[i], delimiter);
    // Skip lines that only contain empty cells/delimiters (e.g. ";;;;")
    if (cells.every((c) => c.trim().length === 0)) continue;

    const get = (idx: number) => (idx >= 0 && idx < cells.length ? cells[idx].trim() : '');

    const clientName = get(colClient >= 0 ? colClient : 0);
    const phone = get(colPhone);
    const email = get(colEmail) || undefined;
    const ico = get(colIco) || undefined;
    const street = get(colStreet) || undefined;
    const city = get(colCity) || undefined;
    const zip = get(colZip) || undefined;
    const patientName = get(colPatient) || undefined;
    const breed = get(colBreed) || undefined;
    const microchip = get(colChip) || undefined;
    const rawSpecies = get(colSpecies);
    const sp = inferSpeciesMeta(rawSpecies, Boolean(patientName));

    const phoneDigits = phone.replace(/[^\d]/g, '');
    let error: string | undefined;
    if (!clientName) {
      error = 'Chybí jméno majitele / klienta.';
    } else if (!phone) {
      error = 'Chybí telefonní číslo klienta.';
    } else if (phoneDigits.length < 6) {
      error = 'Neplatné telefonní číslo klienta (min. 6 číslic).';
    } else if (patientName && !rawSpecies) {
      error = 'Chybí druh zvířete u zadaného pacienta.';
    } else if (patientName && !sp.known) {
      error = `Neznámý druh zvířete: „${rawSpecies}“.`;
    }

    rows.push({
      rowIndex: i,
      clientName,
      phone,
      email,
      ico,
      street,
      city,
      zip,
      patientName,
      speciesName: sp.speciesName,
      speciesCode: sp.speciesCode,
      category: sp.category,
      isFoodProducing: sp.isFoodProducing,
      breed,
      microchip,
      error,
    });
  }

  return {
    delimiter,
    totalRows: rows.length,
    validRows: rows.filter((r) => !r.error).length,
    rows,
  };
}
