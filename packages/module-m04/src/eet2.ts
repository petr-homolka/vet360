import type { Eet2Status, PaymentMethod } from './types.js';

export type EetPracticeMode = 'STANDARD' | 'EET_OFF';

export function resolveEet2InitialStatus(params: {
  paymentMethod: PaymentMethod;
  isContactPayment: boolean;
  practiceMode: EetPracticeMode;
  offline?: boolean;
}): Eet2Status {
  if (!params.isContactPayment || params.paymentMethod === 'bank_transfer') {
    return 'skipped_non_contact';
  }
  if (params.practiceMode === 'EET_OFF') {
    return 'exempt';
  }
  if (params.offline) {
    return 'pending';
  }
  return 'sent';
}

export function buildPohodaXml(docs: Array<{
  docNumber: string;
  variableSymbol: string;
  issuedAt: string;
  totalNet: number;
  totalVat: number;
  totalGross: number;
}>): string {
  const rows = docs
    .map(
      (d) =>
        `  <inv:invoice><inv:invoiceHeader><inv:number><typ:numberRequested>${d.docNumber}</typ:numberRequested></inv:number><inv:symVar>${d.variableSymbol}</inv:symVar><inv:date>${d.issuedAt.slice(0, 10)}</inv:date></inv:invoiceHeader><inv:invoiceSummary><inv:homeCurrency><typ:priceNone>${d.totalNet.toFixed(2)}</typ:priceNone><typ:priceHighVAT>${d.totalVat.toFixed(2)}</typ:priceHighVAT><typ:priceHighSum>${d.totalGross.toFixed(2)}</typ:priceHighSum></inv:homeCurrency></inv:invoiceSummary></inv:invoice>`
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<dat:dataPack version="2.0" application="Vet360">\n${rows}\n</dat:dataPack>`;
}
