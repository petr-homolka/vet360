export interface SpaydParams {
  iban: string;
  amountCzk: number;
  variableSymbol: string;
  message?: string;
}

export function buildCzechSpaydQr(params: SpaydParams): string {
  const cleanIban = params.iban.replace(/\s+/g, '').toUpperCase();
  const cleanVs = params.variableSymbol.replace(/\D/g, '').slice(0, 10);
  const cleanMsg = (params.message ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9 .,-]/g, '')
    .slice(0, 60);

  const parts = [
    'SPD*1.0',
    `ACC:${cleanIban}`,
    `AM:${params.amountCzk.toFixed(2)}`,
    'CC:CZK',
  ];
  if (cleanVs) parts.push(`X-VS:${cleanVs}`);
  if (cleanMsg) parts.push(`MSG:${cleanMsg}`);
  return parts.join('*');
}
