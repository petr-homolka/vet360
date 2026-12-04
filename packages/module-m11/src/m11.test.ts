import { describe, expect, it } from 'vitest';
import {
  buildClinicalAdvice,
  parseDictationDeterministic,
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
});
