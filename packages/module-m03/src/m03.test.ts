import { describe, expect, it } from 'vitest';
import { validateDispensation, type MedicationBatch } from './index.js';

const baseBatch: MedicationBatch = {
  id: 'b1',
  practiceId: 'prac_jana',
  locationId: 'loc_van',
  medicationName: 'Meloxidyl',
  batchNumber: 'MX-2026',
  expirationDate: '2027-06-01',
  stockQty: 50,
  minStockQty: 10,
  unit: 'ml',
  foodProducingAllowed: true,
  defaultWithdrawalDaysMeat: 5,
  defaultWithdrawalDaysMilk: 0,
  defaultWithdrawalDaysEggs: 0,
  targetSpecies: ['psi', 'kočky'],
  receivedAt: '2026-01-01',
};

describe('module-m03 inventory & legal withdrawal rules', () => {
  it('blocks expired batches and expired opened multi-dose vials', () => {
    expect(() =>
      validateDispensation({
        batch: { ...baseBatch, expirationDate: '2026-11-01' },
        quantity: 5,
        onDateIso: '2026-12-04',
        isFoodProducing: false,
        speciesCode: 'PES',
      })
    ).toThrow(/expirovala/);

    expect(() =>
      validateDispensation({
        batch: { ...baseBatch, openedAt: '2026-10-01', openedShelfLifeDays: 28 },
        quantity: 5,
        onDateIso: '2026-12-04',
        isFoodProducing: false,
        speciesCode: 'PES',
      })
    ).toThrow(/po otevření/);
  });

  it('auto-detects off-label against USKVBL target species and enforces 28/7/7 cascade', () => {
    // Giving dog-only drug to goat (KOZ) without justification fails
    expect(() =>
      validateDispensation({
        batch: baseBatch,
        quantity: 2,
        onDateIso: '2026-12-04',
        isFoodProducing: true,
        speciesCode: 'KOZ',
      })
    ).toThrow(/off-label/);

    const res = validateDispensation({
      batch: baseBatch,
      quantity: 2,
      onDateIso: '2026-12-04',
      isFoodProducing: true,
      speciesCode: 'KOZ',
      offLabelJustification: 'Jediné dostupné NSAID v terénu.',
    });
    expect(res.effectiveOffLabel).toBe(true);
    expect(res.withdrawals.daysMeat).toBe(28);
    expect(res.withdrawals.daysMilk).toBe(7);
  });
});
