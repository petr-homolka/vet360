import type {
  CalculatedLineItem,
  CatalogPriceHistoryEntry,
  CatalogPriceKind,
  DocumentTotals,
  LineItemInput,
} from './types.js';

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function computeSaleFromMarkup(purchasePriceNet: number, markupPct: number): number {
  if (!Number.isFinite(purchasePriceNet) || purchasePriceNet < 0) return 0;
  const pct = Number.isFinite(markupPct) ? markupPct : 0;
  return roundMoney(purchasePriceNet * (1 + pct / 100));
}

export function computeMarginMetrics(
  salePriceNet: number,
  purchasePriceNet?: number
): { profitNet: number; markupPct: number; marginPct: number } | null {
  if (
    purchasePriceNet === undefined ||
    purchasePriceNet === null ||
    !Number.isFinite(purchasePriceNet) ||
    !Number.isFinite(salePriceNet)
  ) {
    return null;
  }
  const profitNet = roundMoney(salePriceNet - purchasePriceNet);
  const markupPct =
    purchasePriceNet > 0 ? roundMoney((profitNet / purchasePriceNet) * 100) : 0;
  const marginPct = salePriceNet > 0 ? roundMoney((profitNet / salePriceNet) * 100) : 0;
  return { profitNet, markupPct, marginPct };
}

export function resolvePriceAtDate(
  history: CatalogPriceHistoryEntry[],
  priceKind: CatalogPriceKind,
  asOfDate: string
): CatalogPriceHistoryEntry | undefined {
  const cutoff = asOfDate.slice(0, 10);
  const eligible = history.filter(
    (h) => h.priceKind === priceKind && h.effectiveDate.slice(0, 10) <= cutoff
  );
  if (eligible.length === 0) return undefined;
  eligible.sort((a, b) => {
    const byDate = b.effectiveDate.slice(0, 10).localeCompare(a.effectiveDate.slice(0, 10));
    if (byDate !== 0) return byDate;
    return b.createdAt.localeCompare(a.createdAt);
  });
  return eligible[0];
}

export function computeWeightedAvgPurchasePrice(
  history: CatalogPriceHistoryEntry[],
  asOfDate?: string
): number | undefined {
  const cutoff = asOfDate ? asOfDate.slice(0, 10) : undefined;
  const purchases = history.filter(
    (h) => h.priceKind === 'purchase' && (!cutoff || h.effectiveDate.slice(0, 10) <= cutoff)
  );
  if (purchases.length === 0) return undefined;

  let totalCost = 0;
  let totalWeight = 0;
  for (const p of purchases) {
    const w = p.quantity !== undefined && p.quantity > 0 ? p.quantity : 1;
    totalCost += p.unitPriceNet * w;
    totalWeight += w;
  }
  if (totalWeight <= 0) return undefined;
  return roundMoney(totalCost / totalWeight);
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
