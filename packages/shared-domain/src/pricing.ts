import type {
  CalculatedLineItem,
  DocumentTotals,
  LineItemInput,
} from './types.js';

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function calculateDocumentTotals(
  rawItems: LineItemInput[],
  isVatPayer = true
): DocumentTotals {
  let totalNet = 0;
  let totalVat = 0;
  let totalGross = 0;

  const items: CalculatedLineItem[] = rawItems.map((item) => {
    const effectiveVatRate: 0 | 12 | 21 = isVatPayer ? item.vatRate : 0;
    const lineNet = roundMoney(item.quantity * item.unitPriceNet);
    const lineVat = roundMoney(lineNet * (effectiveVatRate / 100));
    const lineGross = roundMoney(lineNet + lineVat);

    totalNet = roundMoney(totalNet + lineNet);
    totalVat = roundMoney(totalVat + lineVat);
    totalGross = roundMoney(totalGross + lineGross);

    return {
      ...item,
      vatRate: effectiveVatRate,
      lineNet,
      lineVat,
      lineGross,
    };
  });

  return { items, totalNet, totalVat, totalGross };
}
