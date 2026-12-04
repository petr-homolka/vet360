const NBSP = '\u00A0';

/**
 * Inserts non-breaking spaces after Czech single-letter prepositions and conjunctions
 * (k, s, v, z, o, u, a, i) so they never remain orphaned at line endings.
 */
export function applyCzechTypography(text: string): string {
  if (!text) return text;
  return text.replace(/(^|[\s(])([ksvzouaiKSVZOUAI])\s+/g, `$1$2${NBSP}`);
}

export function formatCzk(amount: number): string {
  return `${amount.toLocaleString('cs-CZ', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}${NBSP}Kč`;
}
