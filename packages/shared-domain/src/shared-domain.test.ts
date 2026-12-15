import { describe, expect, it } from 'vitest';
import {
  applyCzechTypography,
  buildCzechSpaydQr,
  buildPatientQrUrl,
  buildPatientUid,
  calculateDocumentTotals,
  calculateWithdrawalDates,
  computeMarginMetrics,
  computeSaleFromMarkup,
  computeWeightedAvgPurchasePrice,
  findSpeciesByCode,
  getSpeciesByCategory,
  resolveActiveVatRate,
  resolvePriceAtDate,
  toCzechVocative,
  type CatalogPriceHistoryEntry,
} from './index.js';

describe('shared-domain core helpers', () => {
  it('generates immutable patient UID and QR URL', () => {
    const uid = buildPatientUid('kon', 2026, 42);
    expect(uid).toBe('VET-KON-2600042');
    expect(buildPatientQrUrl('https://vet360.cz/', uid)).toBe(
      'https://vet360.cz/p/VET-KON-2600042'
    );
  });

  it('calculates document totals for VAT payer and non-VAT payer', () => {
    const items = [
      {
        code: 'VYJ-01',
        name: 'Výjezd do 15 km',
        itemType: 'VISIT_FEE' as const,
        quantity: 1,
        unit: 'výjezd',
        unitPriceNet: 450,
        vatRate: 21 as const,
      },
      {
        code: 'MED-01',
        name: 'Meloxidyl',
        itemType: 'MEDICATION' as const,
        quantity: 2,
        unit: 'ml',
        unitPriceNet: 100,
        vatRate: 12 as const,
      },
    ];

    const vatTotals = calculateDocumentTotals(items, true);
    expect(vatTotals.totalNet).toBe(650);
    expect(vatTotals.totalVat).toBe(118.5);
    expect(vatTotals.totalGross).toBe(768.5);

    const nonVatTotals = calculateDocumentTotals(items, false);
    expect(nonVatTotals.totalVat).toBe(0);
    expect(nonVatTotals.totalGross).toBe(650);
  });

  it('enforces EU 2019/6 cascade minimum withdrawal periods for off-label food-producing animals', () => {
    expect(() =>
      calculateWithdrawalDates({
        visitDate: '2026-12-04',
        isFoodProducing: true,
        isOffLabel: true,
        offLabelJustification: '',
        daysMeat: 5,
        daysMilk: 2,
        daysEggs: 0,
      })
    ).toThrow();

    const res = calculateWithdrawalDates({
      visitDate: '2026-12-04',
      isFoodProducing: true,
      isOffLabel: true,
      offLabelJustification: 'Jediná dostupná účinná látka pro kozu.',
      daysMeat: 5,
      daysMilk: 2,
      daysEggs: 0,
    });
    expect(res.daysMeat).toBe(28);
    expect(res.daysMilk).toBe(7);
    expect(res.daysEggs).toBe(7);
    expect(res.endDateMeat).toBe('2027-01-01');
  });

  it('returns zero withdrawals for non-food-producing animals', () => {
    const res = calculateWithdrawalDates({
      visitDate: '2026-12-04',
      isFoodProducing: false,
      isOffLabel: true,
      daysMeat: 14,
      daysMilk: 0,
      daysEggs: 0,
    });
    expect(res.daysMeat).toBe(0);
    expect(res.endDateMeat).toBeUndefined();
  });

  it('applies Czech non-breaking spaces and builds SPAYD QR', () => {
    expect(applyCzechTypography('Výjezd k pacientovi s horečkou v sobotu')).toBe(
      'Výjezd k\u00A0pacientovi s\u00A0horečkou v\u00A0sobotu'
    );
    expect(toCzechVocative('Petr Homolka / Admin')).toBe('Petře');
    expect(toCzechVocative('Lada Englerová')).toBe('Lado');
    expect(toCzechVocative('MVDr. Jana Nováková')).toBe('Jano');
    expect(toCzechVocative('Tomáš Dvořák')).toBe('Tomáši');
    expect(toCzechVocative('Lucie Králová')).toBe('Lucie');
    expect(toCzechVocative('Marek Svoboda')).toBe('Marku');
    expect(toCzechVocative('Martin Novotný')).toBe('Martine');
    expect(
      buildCzechSpaydQr({
        iban: 'CZ65 0800 0000 1920 0014 5399',
        amountCzk: 768.5,
        variableSymbol: '202600042',
        message: 'Faktura č. 42',
      })
    ).toBe(
      'SPD*1.0*ACC:CZ6508000000192000145399*AM:768.50*CC:CZK*X-VS:202600042*MSG:Faktura c. 42'
    );
  });

  it('segments veterinary species strictly by patient category with breeds', () => {
    const companion = getSpeciesByCategory('COMPANION');
    const equine = getSpeciesByCategory('EQUINE');
    const livestock = getSpeciesByCategory('LIVESTOCK');
    const exotic = getSpeciesByCategory('EXOTIC');
    const wildlife = getSpeciesByCategory('WILDLIFE');

    expect(companion.some((s) => s.code === 'PES')).toBe(true);
    expect(companion.some((s) => s.code === 'KON' || s.code === 'RYB')).toBe(false);
    expect(equine.some((s) => s.code === 'KON')).toBe(true);
    expect(livestock.some((s) => s.code === 'SKO' && s.defaultFoodProducing)).toBe(true);
    expect(exotic.some((s) => s.code === 'ZEL')).toBe(true);
    expect(wildlife.some((s) => s.code === 'JEZ')).toBe(true);
    expect(wildlife.some((s) => s.code === 'PES')).toBe(false);

    expect(findSpeciesByCode('KRZ')?.category).toBe('COMPANION');
    expect(findSpeciesByCode('KRZ')?.defaultFoodProducing).toBe(false);
    expect(findSpeciesByCode('KRA')?.category).toBe('LIVESTOCK');
    expect(findSpeciesByCode('KRA')?.defaultFoodProducing).toBe(true);
    expect((findSpeciesByCode('PES')?.commonBreeds?.length ?? 0)).toBeGreaterThan(5);
  });

  it('computes markup sale price, P&L margin, as-of date lookup, and weighted-average purchase cost', () => {
    expect(computeSaleFromMarkup(25, 68)).toBe(42);
    expect(computeMarginMetrics(42, 25)).toEqual({
      profitNet: 17,
      markupPct: 68,
      marginPct: 40.48,
    });

    const history: CatalogPriceHistoryEntry[] = [
      {
        id: 'ph_1',
        practiceId: 'prac_jana',
        catalogItemId: 'cat_med1',
        priceKind: 'purchase',
        effectiveDate: '2026-01-10',
        unitPriceNet: 20,
        quantity: 10,
        createdAt: '2026-01-10T10:00:00Z',
      },
      {
        id: 'ph_2',
        practiceId: 'prac_jana',
        catalogItemId: 'cat_med1',
        priceKind: 'purchase',
        effectiveDate: '2026-06-15',
        unitPriceNet: 25,
        quantity: 20,
        createdAt: '2026-06-15T10:00:00Z',
      },
      {
        id: 'ph_3',
        practiceId: 'prac_jana',
        catalogItemId: 'cat_med1',
        priceKind: 'sale',
        effectiveDate: '2026-01-10',
        unitPriceNet: 35,
        createdAt: '2026-01-10T10:00:00Z',
      },
      {
        id: 'ph_4',
        practiceId: 'prac_jana',
        catalogItemId: 'cat_med1',
        priceKind: 'sale',
        effectiveDate: '2026-06-15',
        unitPriceNet: 42,
        createdAt: '2026-06-15T10:00:00Z',
      },
    ];

    expect(resolvePriceAtDate(history, 'purchase', '2026-03-01')?.unitPriceNet).toBe(20);
    expect(resolvePriceAtDate(history, 'purchase', '2026-06-15')?.unitPriceNet).toBe(25);
    expect(resolvePriceAtDate(history, 'sale', '2026-03-01')?.unitPriceNet).toBe(35);
    expect(resolvePriceAtDate(history, 'sale', '2026-12-01')?.unitPriceNet).toBe(42);
    // (10*20 + 20*25) / 30 = 700 / 30 = 23.33
    expect(computeWeightedAvgPurchasePrice(history, '2026-12-01')).toBe(23.33);
    expect(computeWeightedAvgPurchasePrice(history, '2026-03-01')).toBe(20);
  });

  it('activates scheduled VAT rate on validFrom date and deactivates previous rate automatically', () => {
    const schedule = [
      { id: 'v1', rate: 21, validFrom: '2024-01-01', label: 'Základní 2024' },
      { id: 'v2', rate: 22, validFrom: '2027-01-01', label: 'Nová sazba 2027' },
    ];
    const before = resolveActiveVatRate(schedule, 21, '2026-12-14');
    expect(before.activeRate).toBe(21);
    expect(before.entries[0].status).toBe('active');
    expect(before.entries[1].status).toBe('scheduled');

    const after = resolveActiveVatRate(schedule, 21, '2027-01-01');
    expect(after.activeRate).toBe(22);
    expect(after.entries[0].status).toBe('inactive');
    expect(after.entries[1].status).toBe('active');
  });

  it('tracks Czech VAT categories (21% standard, 12% reduced, 0% zero) independently when one changes', () => {
    const schedule = [
      { id: 'std_24', category: 'standard', rate: 21, validFrom: '2024-01-01', label: 'Základní sazba' },
      { id: 'red_24', category: 'reduced', rate: 12, validFrom: '2024-01-01', label: 'Snížená sazba' },
      { id: 'zero_24', category: 'zero', rate: 0, validFrom: '2024-01-01', label: 'Osvobozeno' },
      { id: 'red_27', category: 'reduced', rate: 13, validFrom: '2027-01-01', label: 'Snížená sazba' },
    ];
    const before = resolveActiveVatRate(schedule, 21, '2026-12-14');
    expect(before.activeByCategory.standard.rate).toBe(21);
    expect(before.activeByCategory.reduced.rate).toBe(12);
    expect(before.activeByCategory.zero.rate).toBe(0);
    expect(before.entries.find((e) => e.id === 'red_27')?.status).toBe('scheduled');

    const after = resolveActiveVatRate(schedule, 21, '2027-01-01');
    expect(after.activeByCategory.standard.rate).toBe(21);
    expect(after.activeByCategory.reduced.rate).toBe(13);
    expect(after.entries.find((e) => e.id === 'red_24')?.status).toBe('inactive');
    expect(after.entries.find((e) => e.id === 'red_27')?.status).toBe('active');
    expect(after.entries.find((e) => e.id === 'std_24')?.status).toBe('active');
  });
});
