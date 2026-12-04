export function buildPatientUid(
  speciesCode: string,
  year: number,
  sequenceNumber: number
): string {
  const cleanSpecies =
    speciesCode
      .trim()
      .toUpperCase()
      .replace(/[^A-Z]/g, '')
      .slice(0, 3) || 'OTH';
  const seqPadded = String(Math.max(1, Math.floor(sequenceNumber))).padStart(5, '0');
  const yr = String(year).slice(-2);
  return `VET-${cleanSpecies}-${yr}${seqPadded}`;
}

export function buildPatientQrUrl(baseAppUrl: string, patientUid: string): string {
  const normalizedBase = baseAppUrl.replace(/\/+$/, '');
  return `${normalizedBase}/p/${encodeURIComponent(patientUid)}`;
}
