export interface GroundedLabParameter {
  analyte: string;
  value: number;
  unit: string;
  refRange: string;
  status: 'low' | 'normal' | 'high';
  sourceQuote: string;
  confidence: 'high' | 'medium' | 'low';
  needsReview: boolean;
}

export interface GroundedLabReportResult {
  source: 'deterministic-fallback' | 'gemini-live';
  parameters: GroundedLabParameter[];
  abnormalCount: number;
  clinicalSummary: string;
  warnings: string[];
}

interface LabRuleDef {
  analyte: string;
  aliases: RegExp;
  defaultUnit: string;
  defaultMin: number;
  defaultMax: number;
}

const LAB_RULES: LabRuleDef[] = [
  { analyte: 'ALT (GPT)', aliases: /\b(?:alt|gpt)\b/i, defaultUnit: 'U/l', defaultMin: 10, defaultMax: 100 },
  { analyte: 'AST (GOT)', aliases: /\b(?:ast|got)\b/i, defaultUnit: 'U/l', defaultMin: 10, defaultMax: 90 },
  {
    analyte: 'ALP',
    aliases: /\b(?:alp|alkalická fosfatáza|alkalicka fosfataza|alkp)\b/i,
    defaultUnit: 'U/l',
    defaultMin: 20,
    defaultMax: 150,
  },
  { analyte: 'GGT', aliases: /\bggt\b/i, defaultUnit: 'U/l', defaultMin: 0, defaultMax: 12 },
  { analyte: 'Urea (Močovina)', aliases: /\b(?:urea|močovina|mocovina|bun)\b/i, defaultUnit: 'mmol/l', defaultMin: 3.3, defaultMax: 9.2 },
  { analyte: 'Kreatinin (CREA)', aliases: /\b(?:crea|kreatinin|creatinine)\b/i, defaultUnit: 'µmol/l', defaultMin: 44, defaultMax: 159 },
  { analyte: 'Glukóza (GLU)', aliases: /\b(?:glu|glukóza|glukoza|glucose)\b/i, defaultUnit: 'mmol/l', defaultMin: 3.9, defaultMax: 6.7 },
  {
    analyte: 'Celková bílkovina (TP)',
    aliases: /\b(?:tp|celková bílkovina|celkova bilkovina|total protein)\b/i,
    defaultUnit: 'g/l',
    defaultMin: 54,
    defaultMax: 75,
  },
  { analyte: 'Albumin (ALB)', aliases: /\b(?:alb|albumin)\b/i, defaultUnit: 'g/l', defaultMin: 25, defaultMax: 40 },
  { analyte: 'CRP', aliases: /\bcrp\b/i, defaultUnit: 'mg/l', defaultMin: 0, defaultMax: 10 },
  { analyte: 'WBC (Leukocyty)', aliases: /\b(?:wbc|leukocyty)\b/i, defaultUnit: '×10⁹/l', defaultMin: 6.0, defaultMax: 17.0 },
  { analyte: 'RBC (Erytrocyty)', aliases: /\b(?:rbc|erytrocyty)\b/i, defaultUnit: '×10¹²/l', defaultMin: 5.5, defaultMax: 8.5 },
  { analyte: 'HGB (Hemoglobin)', aliases: /\b(?:hgb|hemoglobin)\b/i, defaultUnit: 'g/l', defaultMin: 120, defaultMax: 180 },
  { analyte: 'HCT (Hematokrit)', aliases: /\b(?:hct|hematokrit)\b/i, defaultUnit: 'l/l', defaultMin: 0.37, defaultMax: 0.55 },
  { analyte: 'PLT (Trombocyty)', aliases: /\b(?:plt|trombocyty)\b/i, defaultUnit: '×10⁹/l', defaultMin: 150, defaultMax: 500 },
  { analyte: 'T4 (Tyroxin)', aliases: /\b(?:tt4|t4|tyroxin)\b/i, defaultUnit: 'nmol/l', defaultMin: 13, defaultMax: 51 },
];

export function parseLabReportText(rawText: string): GroundedLabReportResult {
  const lines = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const parameters: GroundedLabParameter[] = [];
  const seen = new Set<string>();

  for (const line of lines) {
    for (const rule of LAB_RULES) {
      if (seen.has(rule.analyte)) continue;
      if (!rule.aliases.test(line)) continue;

      // Strip ISO dates & Czech dotted dates before matching ref range or assay value
      // (while preserving the intact original `line` for verbatim `sourceQuote`).
      const strippedDates = line
        .replace(rule.aliases, '')
        .replace(/\b\d{4}-\d{1,2}-\d{1,2}\b/g, ' ')
        .replace(/\b\d{1,2}\.\d{1,2}\.\d{2,4}\b/g, ' ')
        .trim();

      // Match optional reference range (a - b) first, then strip non-range assay annotations like "(37°C)"
      const rangeMatch = /(\d+(?:[.,]\d+)?)\s*[-–]\s*(\d+(?:[.,]\d+)?)/.exec(strippedDates);
      const withoutRange = (rangeMatch ? strippedDates.replace(rangeMatch[0], ' ') : strippedDates)
        .replace(/\([^)]*°C[^)]*\)/gi, ' ')
        .replace(/\(\s*IFCC\s*\)/gi, ' ');

      const numMatch = /(\d+(?:[.,]\d+)?)\s*([a-zA-Zµ%/×¹²⁹\d]*)/.exec(withoutRange);
      if (!numMatch) continue;

      const value = Number(numMatch[1].replace(',', '.'));
      if (!Number.isFinite(value)) continue;

      let unit = (numMatch[2] || rule.defaultUnit).trim();
      if (!unit || /^\d+$/.test(unit) || unit === 'H' || unit === 'L') unit = rule.defaultUnit;

      let min = rule.defaultMin;
      let max = rule.defaultMax;
      let refSource: 'inline' | 'default' = 'default';
      if (rangeMatch) {
        const parsedMin = Number(rangeMatch[1].replace(',', '.'));
        const parsedMax = Number(rangeMatch[2].replace(',', '.'));
        if (Number.isFinite(parsedMin) && Number.isFinite(parsedMax) && parsedMax > parsedMin) {
          min = parsedMin;
          max = parsedMax;
          refSource = 'inline';
        }
      }

      // Detect explicit lab flags without confusing lowercase units (e.g. "U/l" or "g/l")
      const isHighFlag =
        /\b(?:high|vysok[ýé]|zvýšen\w*)\b/i.test(line) ||
        /(?:^|\s)H(?=\s|$|\))/.test(line) ||
        /(?:^|\s)\+\+?(?=\s|$|\))/.test(line);
      const isLowFlag =
        /\b(?:low|nízk[ýé]|snížen\w*)\b/i.test(line) || /(?:^|\s)L(?=\s|$|\))/.test(line);

      let status: 'low' | 'normal' | 'high' = 'normal';
      if (value < min) status = 'low';
      else if (value > max) status = 'high';
      else if (isHighFlag) status = 'high';
      else if (isLowFlag) status = 'low';

      seen.add(rule.analyte);
      parameters.push({
        analyte: rule.analyte,
        value,
        unit,
        refRange: `${min}–${max}`,
        status,
        sourceQuote: line,
        confidence: refSource === 'inline' ? 'high' : 'medium',
        needsReview: status !== 'normal' || refSource === 'default',
      });
      break;
    }
  }

  const abnormals = parameters.filter((p) => p.status !== 'normal');
  const warnings: string[] = [];
  if (parameters.length === 0) {
    warnings.push('V textu nebyly rozpoznány standardní biochemické ani hematologické parametry.');
  } else {
    warnings.push('Hodnoty s vyznačeným rozsahem vyžadují závěrečné klinické zhodnocení veterinárním lékařem.');
  }

  const clinicalSummary =
    parameters.length === 0
      ? 'Nepodařilo se vytěžit žádné laboratorní hodnoty.'
      : abnormals.length === 0
        ? `Analyzováno ${parameters.length} laboratorních parametrů — všechny v referenčním rozmezí.`
        : `Z ${parameters.length} parametrů odchylka (${abnormals.length}×): ` +
          abnormals
            .map(
              (a) =>
                `${a.analyte} ${a.value} ${a.unit} (${a.status === 'high' ? 'zvýšeno' : 'sníženo'} oproti ${a.refRange})`
            )
            .join('; ');

  return {
    source: 'deterministic-fallback',
    parameters,
    abnormalCount: abnormals.length,
    clinicalSummary,
    warnings,
  };
}
