import { describe, expect, it } from 'vitest';
import { buildPohodaXml, resolveEet2InitialStatus } from './index.js';

describe('module-m04 EET 2.0 rules & Pohoda export', () => {
  it('classifies contact vs remote bank_transfer payments and EET_OFF mode accurately', () => {
    expect(
      resolveEet2InitialStatus({
        paymentMethod: 'cash',
        isContactPayment: true,
        practiceMode: 'STANDARD',
      })
    ).toBe('sent');

    expect(
      resolveEet2InitialStatus({
        paymentMethod: 'bank_transfer',
        isContactPayment: false,
        practiceMode: 'STANDARD',
      })
    ).toBe('skipped_non_contact');

    expect(
      resolveEet2InitialStatus({
        paymentMethod: 'qr',
        isContactPayment: true,
        practiceMode: 'EET_OFF',
      })
    ).toBe('exempt');

    expect(
      resolveEet2InitialStatus({
        paymentMethod: 'cash',
        isContactPayment: true,
        practiceMode: 'STANDARD',
        offline: true,
      })
    ).toBe('pending');
  });

  it('builds valid Pohoda XML summary export', () => {
    const xml = buildPohodaXml([
      {
        docNumber: 'FAK-2026-00001',
        variableSymbol: '202600001',
        issuedAt: '2026-12-04T12:00:00Z',
        totalNet: 1000,
        totalVat: 210,
        totalGross: 1210,
      },
    ]);
    expect(xml).toContain('<inv:symVar>202600001</inv:symVar>');
    expect(xml).toContain('1210.00');
  });
});
