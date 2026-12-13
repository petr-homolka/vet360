import { describe, expect, it } from 'vitest';
import { buildIsdocXml, buildPohodaXml, resolveEet2InitialStatus } from './index.js';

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

  it('builds escaped ISDOC 6.0.2 XML invoice export', () => {
    const isdoc = buildIsdocXml({
      doc: {
        id: 'doc_1',
        docType: 'invoice',
        docNumber: 'FAK-2026-00001',
        variableSymbol: '202600001',
        issuedAt: '2026-12-10T10:00:00Z',
        dueDate: '2026-12-24',
        totalNet: 1000,
        totalVat: 210,
        totalGross: 1210,
        items: [
          {
            code: 'VYK-01',
            name: 'Vyšetření <pes & kočka>',
            quantity: 1,
            unit: 'úkon',
            unitPriceNet: 1000,
            vatRate: 21,
          },
        ],
      },
      practice: {
        name: 'Vet360 Praxe',
        ico: '12345678',
        dic: 'CZ12345678',
        iban: 'CZ6508000000192000145399',
      },
      client: {
        displayName: 'Jan Novák',
      },
    });
    expect(isdoc).toContain('version="6.0.2"');
    expect(isdoc).toContain('<TaxSubTotal>');
    expect(isdoc).toContain('<AlreadyClaimedTaxInclusiveAmount>0.00</AlreadyClaimedTaxInclusiveAmount>');
    expect(isdoc).toContain('<IBAN>CZ6508000000192000145399</IBAN>\n        <VariableSymbol>202600001</VariableSymbol>');
    expect(isdoc).toContain('Vyšetření &lt;pes &amp; kočka&gt;');

    const nonVat = buildIsdocXml({
      doc: {
        id: 'doc_2',
        docType: 'receipt',
        docNumber: 'UCT-2026-00001',
        variableSymbol: '202600002',
        issuedAt: '2026-12-10T10:00:00Z',
        totalNet: 500,
        totalVat: 0,
        totalGross: 500,
        items: [{ code: 'VYK-02', name: 'Kontrola', quantity: 1, unit: 'úkon', unitPriceNet: 500, vatRate: 21 }],
      },
      practice: { name: 'Neplátce s.r.o.', dic: 'CZ11223344', isVatPayer: false },
    });
    expect(nonVat).toContain('<VATApplicable>false</VATApplicable>');
    expect(nonVat).toContain('<Percent>0</Percent>');
    expect(nonVat).toContain('<LineExtensionTaxAmount>0.00</LineExtensionTaxAmount>');
  });
});
