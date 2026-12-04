import type {
  ClinicalAdviceResponse,
  ExternalRecordIngestion,
  ExtractedVisitDraft,
  ScannedStockIntakeItem,
} from './types.js';

export function parseDictationDeterministic(transcript: string): ExtractedVisitDraft {
  const clean = transcript.trim();
  const tempMatch = clean.match(/teplot[au]?\s*([0-9]{2}[.,][0-9])/i);
  const batchMatch = clean.match(/šarž[ei]?\s*([A-Z0-9-]{3,20})/i);
  const doseMatch = clean.match(/([0-9]+(?:[.,][0-9]+)?)\s*(ml|tbl|ks|mg)/i);
  const zoneMatch = clean.match(/pásm[ou]\s*([12])/i);

  const warnings: string[] = [];
  if (!batchMatch) warnings.push('V diktátu nebylo rozpoznáno číslo šarže léčiva – doplňte před potvrzením.');
  if (!tempMatch) warnings.push('Teplota pacienta nebyla zmíněna.');

  return {
    source: 'deterministic-fallback',
    anamnesis: clean,
    clinicalFindings: tempMatch ? `Tělesná teplota ${tempMatch[1]} °C.` : 'Klinické vyšetření dle diktátu.',
    diagnosisText: clean.toLowerCase().includes('kolik')
      ? 'Kolikový syndrom'
      : clean.toLowerCase().includes('očkov') || clean.toLowerCase().includes('vakcin')
        ? 'Preventivní vakcinace'
        : 'Klinické vyšetření (doplnit diagnózu)',
    therapySummary: doseMatch
      ? `Aplikováno ${doseMatch[1]} ${doseMatch[2]} dle protokolu.`
      : 'Terapie dle záznamu lékařky.',
    clientInstructions: 'Sledujte stav pacienta v příštích 24 hodinách. Při zhoršení ihned volejte.',
    suggestedBatchNumber: batchMatch ? batchMatch[1].toUpperCase() : undefined,
    suggestedQuantity: doseMatch ? Number(doseMatch[1].replace(',', '.')) : undefined,
    suggestedVisitFeeCode: zoneMatch ? `VYJ-P${zoneMatch[1]}` : 'VYJ-P1',
    warnings,
  };
}

export function parseStockIntakeText(rawText: string): ScannedStockIntakeItem[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return [];

  return lines.map((line) => {
    const expMatch = line.match(/(20[2-3][0-9]-[01][0-9]-[0-3][0-9]|[0-3]?[0-9]\.[01]?[0-9]\.20[2-3][0-9])/);
    let expIso = '2027-12-31';
    if (expMatch) {
      const val = expMatch[1];
      if (val.includes('.')) {
        const [d, m, y] = val.split('.');
        expIso = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
      } else {
        expIso = val;
      }
    }
    const batchMatch = line.match(/(?:šarže|lot|s\.?č\.?)\s*[:#]?\s*([A-Z0-9-]{3,20})/i);
    const qtyMatch = line.match(/(\d+(?:[.,]\d+)?)\s*(ks|bal|ml|tbl|dávka)/i);
    const nameCandidate = line
      .replace(/(?:šarže|lot|exp\.?|exspirace).*$/i, '')
      .trim()
      .slice(0, 80);

    return {
      medicationQuery: nameCandidate || line.slice(0, 40),
      batchNumber: batchMatch ? batchMatch[1].toUpperCase() : 'KONTROLA-RUČNĚ',
      expirationDate: expIso,
      quantity: qtyMatch ? Number(qtyMatch[1].replace(',', '.')) : 1,
      unit: qtyMatch ? qtyMatch[2] : 'ks',
      confidenceNote: batchMatch && expMatch ? 'Rozpoznáno automaticky' : 'Zkontrolujte šarži/expiraci',
    };
  });
}

export function parseExternalClinicalRecord(rawText: string): ExternalRecordIngestion {
  const allergies: string[] = [];
  if (/penicilin/i.test(rawText)) allergies.push('Podezření na alergii na peniciliny');
  if (/nsaid|meloxikam|karprofen/i.test(rawText)) allergies.push('Poznámka k citlivosti na NSAID');

  const chronic: string[] = [];
  if (/diabet|cukrovk/i.test(rawText)) chronic.push('Diabetes mellitus');
  if (/kolik/i.test(rawText)) chronic.push('Opakované kolikové epizody');
  if (/srdeč|kardi/i.test(rawText)) chronic.push('Kardiologické sledování');

  return {
    extractedAllergies: allergies,
    chronicConditions: chronic,
    structuredTimelineSummary: rawText.trim().slice(0, 600),
  };
}

export function buildClinicalAdvice(speciesCode: string, symptoms: string): ClinicalAdviceResponse {
  const lower = symptoms.toLowerCase();
  const diffs = lower.includes('kolik')
    ? ['Spastická kolika', 'Zácpa velkého kolonu', 'Plynová kolika / torze (vyloučit rektálním vyšetřením)']
    : ['Akutní gastroenteritida', 'Infekční onemocnění horních cest dýchacích', 'Parazitární zátěž'];

  const safety: string[] = [];
  if (speciesCode === 'KOC') {
    safety.push('POZOR KOČKA: Přísný zákaz paracetamolu a permethrinu (fatální toxicita).');
  }
  if (speciesCode === 'KON') {
    safety.push('POZOR KŮŇ: Ověřit oddíl IX pasu (potravinový vs. vyřazený) před podáním NSAID.');
  }
  if (speciesCode === 'ZEL' || speciesCode === 'AGA') {
    safety.push('POZOR PLAZ: Dávkování a metabolická clearance závisí na teplotě terária (POTZ).');
  }

  return {
    differentialDiagnoses: diffs,
    speciesSafetyAlerts: safety,
    recommendedObservationHours: lower.includes('kolik') ? 24 : 48,
    references: [
      {
        title: 'EMA / CVMP Veterinary Medicinal Products Database (UPD)',
        source: 'European Medicines Agency',
        url: 'https://medicines.health.europa.eu/veterinary/',
      },
      {
        title: 'Merck Veterinary Manual – Species Pharmacology & Toxicology',
        source: 'MSD Veterinary Manual',
        url: 'https://www.merckvetmanual.com/',
      },
    ],
  };
}
