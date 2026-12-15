import { describe, expect, it } from 'vitest';
import {
  buildClinicalAdvice,
  parseDictationDeterministic,
  parseLabReportText,
  parseStockIntakeText,
} from './index.js';

describe('module-m11 AI assistant deterministic parsers & safety alerts', () => {
  it('extracts structured visit draft from Czech field dictation', () => {
    const res = parseDictationDeterministic(
      'Vyšetření klisny Bety, mírná kolika, teplota 38,1, podáno 10 ml Buscopanu, šarže 25B14, pásmo 2.'
    );
    expect(res.clinicalFindings).toContain('38,1');
    expect(res.diagnosisText).toContain('Kolik');
    expect(res.suggestedBatchNumber).toBe('25B14');
    expect(res.suggestedQuantity).toBe(10);
    expect(res.suggestedVisitFeeCode).toBe('VYJ-P2');
  });

  it('parses medicine boxes / delivery notes with batch and expiry', () => {
    const items = parseStockIntakeText(
      'Meloxidyl 1,5 mg/ml šarže MEL-991 exp. 2028-04-30 5 bal'
    );
    expect(items).toHaveLength(1);
    expect(items[0].batchNumber).toBe('MEL-991');
    expect(items[0].expirationDate).toBe('2028-04-30');
    expect(items[0].quantity).toBe(5);
  });

  it('includes species toxicity warning for cats and verifiable references', () => {
    const advice = buildClinicalAdvice('KOC', 'horečka');
    expect(advice.speciesSafetyAlerts[0]).toContain('paracetamolu');
    expect(advice.references.length).toBeGreaterThanOrEqual(2);
  });

  it('parses veterinary lab report with verbatim source quotes and abnormal flags', () => {
    const sample = [
      'ALT (37°C)  184  U/l  (10 - 100)  H  2026-12-13',
      'Kreatinin  215  umol/l  (44 - 159)  HIGH',
      'WBC  4.1  10^9/l  (6.0 - 17.0)  L',
      'Glukoza  5.2  mmol/l  (3.9 - 6.7)',
      'Albumin  32  g/l  ++',
    ].join('\n');

    const res = parseLabReportText(sample);
    expect(res.parameters).toHaveLength(5);
    expect(res.abnormalCount).toBe(4);
    expect(res.parameters[0].analyte).toContain('ALT');
    expect(res.parameters[0].value).toBe(184);
    expect(res.parameters[0].status).toBe('high');
    expect(res.parameters[0].sourceQuote).toBe('ALT (37°C)  184  U/l  (10 - 100)  H  2026-12-13');
    expect(res.parameters[2].status).toBe('low');
    expect(res.parameters[3].status).toBe('normal');
    expect(res.parameters[4].status).toBe('high');
    expect(res.parameters[4].needsReview).toBe(true);
    expect(res.clinicalSummary).toContain('ALT');

    const emptyRes = parseLabReportText('jen poznámka bez laboratorních hodnot');
    expect(emptyRes.parameters).toHaveLength(0);
    expect(emptyRes.warnings.length).toBeGreaterThan(0);
  });
});
