import { applyCzechTypography, type Client, type Patient } from '@vet360/shared-domain';
import { formatDateCz, formatVisitStatus } from '@vet360/ui';

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface ClinicalReportPrintInput {
  practiceName?: string;
  practiceIco?: string;
  practicePhone?: string;
  practiceEmail?: string;
  vetName?: string;
  patient?: Patient;
  owner?: Client;
  visit: {
    visitNumber: string;
    visitDate: string;
    status: string;
    isSurgery?: boolean;
    anesthesiaNote?: string;
    anamnesis?: string;
    clinicalFindings?: string;
    diagnosisText?: string;
    therapySummary?: string;
    clientInstructions?: string;
    prescriptions?: Array<{
      medicineName: string;
      dosage: string;
      frequency: string;
      duration: string;
      nextReviewDate?: string;
    }>;
  };
}

export function buildClinicalReportHtml(input: ClinicalReportPrintInput): string {
  const { visit, patient, owner } = input;
  const rxs = visit.prescriptions ?? [];
  const rxRows = rxs
    .map(
      (rx) => `
      <tr>
        <td><strong>${escapeHtml(rx.medicineName)}</strong></td>
        <td>${escapeHtml(rx.dosage)}</td>
        <td>${escapeHtml(rx.frequency)}</td>
        <td>${escapeHtml(rx.duration)}</td>
        <td>${rx.nextReviewDate ? escapeHtml(formatDateCz(rx.nextReviewDate)) : '—'}</td>
      </tr>`
    )
    .join('');

  return `<!doctype html>
<html lang="cs">
<head>
  <meta charset="utf-8" />
  <title>Lékařská zpráva ${escapeHtml(visit.visitNumber)}</title>
  <style>
    @page { size: A4; margin: 16mm; }
    * { box-sizing: border-box; }
    body { font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif; font-size: 13px; line-height: 1.5; color: #1b1b1b; margin: 0; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0b996f; padding-bottom: 12px; margin-bottom: 18px; }
    .title { font-size: 20px; font-weight: 700; margin: 0 0 4px 0; }
    .muted { color: #696969; font-size: 12px; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 16px; }
    .box { border: 1px solid #e3e3e3; border-radius: 10px; padding: 10px 12px; }
    .box h3 { margin: 0 0 6px 0; font-size: 13px; text-transform: uppercase; letter-spacing: 0.04em; color: #696969; }
    .section { margin-bottom: 14px; }
    .section h2 { font-size: 14px; margin: 0 0 4px 0; color: #1b1b1b; border-left: 3px solid #6358de; padding-left: 8px; }
    table { width: 100%; border-collapse: collapse; margin-top: 6px; font-size: 12.5px; }
    th, td { border: 1px solid #e3e3e3; padding: 6px 8px; text-align: left; }
    th { background: #f4f5f7; font-weight: 600; }
    .instructions { background: #f2fcf6; border: 1px solid #b9ead3; border-radius: 10px; padding: 10px 12px; white-space: pre-wrap; }
    .signs { display: flex; justify-content: space-between; margin-top: 28px; padding-top: 14px; border-top: 1px dashed #d4d4d4; }
    .sign-box { width: 44%; text-align: center; padding-top: 28px; border-top: 1px solid #1b1b1b; font-size: 12px; color: #696969; }
    @media print { .no-print { display: none; } }
  </style>
</head>
<body>
  <div class="no-print" style="margin-bottom: 14px; text-align: right;">
    <button onclick="window.print()" style="padding: 8px 16px; border-radius: 10px; border: none; background: #1b1b1b; color: #fff; cursor: pointer; font-weight: 600;">Vytisknout A4 zprávu</button>
  </div>
  <div class="header">
    <div>
      <h1 class="title">Veterinární lékařská zpráva</h1>
      <div class="muted">Číslo návštěvy: <strong>${escapeHtml(visit.visitNumber)}</strong> · Datum: <strong>${escapeHtml(formatDateCz(visit.visitDate))}</strong> · Stav: ${escapeHtml(formatVisitStatus(visit.status))}</div>
    </div>
    <div style="text-align: right;">
      <strong>${escapeHtml(input.practiceName || 'Vetivo Veterinární praxe')}</strong><br />
      ${input.practiceIco ? `<span class="muted">IČO: ${escapeHtml(input.practiceIco)}</span><br />` : ''}
      ${input.practicePhone ? `<span class="muted">Tel.: ${escapeHtml(input.practicePhone)}</span>` : ''}
    </div>
  </div>

  <div class="grid">
    <div class="box">
      <h3>Pacient</h3>
      <div><strong>${escapeHtml(patient?.name ?? '—')}</strong> (${escapeHtml(patient?.uid ?? '—')})</div>
      <div>Druh: ${escapeHtml(patient?.speciesName ?? '—')}${patient?.breed ? `, ${escapeHtml(patient.breed)}` : ''}</div>
      <div>Kategorie: ${patient?.isFoodProducing ? 'Potravinové zvíře' : 'Nepotravinové zvíře'}</div>
    </div>
    <div class="box">
      <h3>Majitel / chovatel</h3>
      <div><strong>${escapeHtml(owner?.displayName ?? '—')}</strong></div>
      <div>${escapeHtml(owner?.billingAddress?.street ?? '')} ${escapeHtml(owner?.billingAddress?.city ?? '')}</div>
      <div>${owner?.phone ? `Tel.: ${escapeHtml(owner.phone)}` : ''}${owner?.farmNumber ? ` · Reg. č. hospodářství: ${escapeHtml(owner.farmNumber)}` : ''}</div>
    </div>
  </div>

  <div class="section">
    <h2>Diagnóza / závěr</h2>
    <div><strong>${escapeHtml(applyCzechTypography(visit.diagnosisText || 'Klinické vyšetření'))}</strong></div>
  </div>

  ${visit.anamnesis ? `<div class="section"><h2>Anamnéza</h2><div>${escapeHtml(applyCzechTypography(visit.anamnesis))}</div></div>` : ''}
  ${visit.clinicalFindings ? `<div class="section"><h2>Klinický nález</h2><div>${escapeHtml(applyCzechTypography(visit.clinicalFindings))}</div></div>` : ''}
  ${visit.therapySummary ? `<div class="section"><h2>Provedená terapie</h2><div>${escapeHtml(applyCzechTypography(visit.therapySummary))}</div></div>` : ''}
  ${visit.isSurgery && visit.anesthesiaNote ? `<div class="section"><h2>Anestezie a zákrok</h2><div>${escapeHtml(applyCzechTypography(visit.anesthesiaNote))}</div></div>` : ''}

  ${
    rxs.length > 0
      ? `<div class="section">
      <h2>Předepsaná / aplikovaná léčiva</h2>
      <table>
        <thead><tr><th>Přípravek</th><th>Dávka</th><th>Frekvence</th><th>Doba</th><th>Kontrola</th></tr></thead>
        <tbody>${rxRows}</tbody>
      </table>
    </div>`
      : ''
  }

  ${
    visit.clientInstructions
      ? `<div class="section">
      <h2>Pokyny pro majitele</h2>
      <div class="instructions">${escapeHtml(applyCzechTypography(visit.clientInstructions))}</div>
    </div>`
      : ''
  }

  <div class="signs">
    <div class="sign-box">${escapeHtml(input.vetName || 'Ošetřující veterinární lékař/ka')}</div>
    <div class="sign-box">Převzetí zprávy majitelem / chovatelem</div>
  </div>
</body>
</html>`;
}

export function buildFoodAnimalTreatmentRecordHtml(input: ClinicalReportPrintInput): string {
  const { visit, patient, owner } = input;
  const rxs = visit.prescriptions ?? [];
  const rows =
    rxs.length > 0
      ? rxs
          .map(
            (rx) => `
      <tr>
        <td>${escapeHtml(formatDateCz(visit.visitDate))}</td>
        <td><strong>${escapeHtml(rx.medicineName)}</strong></td>
        <td>${escapeHtml(rx.dosage)} · ${escapeHtml(rx.frequency)} · ${escapeHtml(rx.duration)}</td>
        <td>Dle SPC / etikety léčiva (ověřeno v lékové knize)</td>
        <td>${escapeHtml(input.vetName || 'Ošetřující vet.')}</td>
      </tr>`
          )
          .join('')
      : `<tr>
        <td>${escapeHtml(formatDateCz(visit.visitDate))}</td>
        <td>${escapeHtml(visit.therapySummary || 'Bez aplikace LP')}</td>
        <td>Dle klinického záznamu</td>
        <td>Bez ochranné lhůty</td>
        <td>${escapeHtml(input.vetName || 'Ošetřující vet.')}</td>
      </tr>`;

  return `<!doctype html>
<html lang="cs">
<head>
  <meta charset="utf-8" />
  <title>Záznam o léčení potravinového zvířete ${escapeHtml(visit.visitNumber)}</title>
  <style>
    @page { size: A4 landscape; margin: 14mm; }
    * { box-sizing: border-box; }
    body { font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif; font-size: 12.5px; color: #1b1b1b; margin: 0; }
    h1 { font-size: 18px; margin: 0 0 4px 0; }
    .sub { font-size: 12px; color: #696969; margin-bottom: 14px; }
    .meta { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 14px; }
    .card { border: 1px solid #d4d4d4; border-radius: 8px; padding: 8px 10px; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    th, td { border: 1px solid #999; padding: 7px 9px; text-align: left; }
    th { background: #f4f5f7; }
    .warn { margin-top: 12px; padding: 8px 10px; border-radius: 8px; background: #fff7e6; border: 1px solid #f0b429; font-size: 12px; }
    .signs { display: flex; justify-content: space-between; margin-top: 32px; }
    .sign { width: 42%; border-top: 1px solid #1b1b1b; text-align: center; padding-top: 6px; font-size: 12px; color: #696969; }
    @media print { .no-print { display: none; } }
  </style>
</head>
<body>
  <div class="no-print" style="margin-bottom: 10px; text-align: right;">
    <button onclick="window.print()" style="padding: 8px 16px; border-radius: 8px; border: none; background: #1b1b1b; color: #fff; cursor: pointer;">Vytisknout záznam SVS ČR</button>
  </div>
  <h1>ZÁZNAM O POUŽITÍ LÉČIVÉHO PŘÍPRAVKU U POTRAVINOVÉHO ZVÍŘETE</h1>
  <div class="sub">Dle zákona č. 166/1999 Sb. (veterinární zákon) a vyhlášky č. 344/2008 Sb. · Záznam č. ${escapeHtml(visit.visitNumber)}</div>
  <div class="meta">
    <div class="card"><strong>Chovatel / Hospodářství</strong><br />${escapeHtml(owner?.displayName ?? '—')}<br />Reg. č. hospodářství: ${escapeHtml(owner?.farmNumber ?? 'Neuvedeno')}</div>
    <div class="card"><strong>Zvíře / Skupina</strong><br />${escapeHtml(patient?.name ?? '—')} (${escapeHtml(patient?.speciesName ?? '—')})<br />UID: ${escapeHtml(patient?.uid ?? '—')}${patient?.isGroup ? ` · Počet: ${patient.animalCount} ks` : ''}</div>
    <div class="card"><strong>Veterinární lékař</strong><br />${escapeHtml(input.practiceName || 'Vetivo')}<br />${escapeHtml(input.vetName || 'Ošetřující veterinář')}</div>
  </div>
  <table>
    <thead>
      <tr><th>Datum podání</th><th>Název léčivého přípravku</th><th>Dávkování a doba podání</th><th>Ochranná lhůta (maso / mléko / vejce)</th><th>Aplikoval</th></tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>
  <div class="warn"><strong>Upozornění pro chovatele:</strong> Chovatel je povinen uchovávat tento záznam po dobu nejméně 5 let pro kontrolu Státní veterinární správy (SVS ČR) a před uplynutím ochranné lhůty nesmí uvolnit zvíře ani jeho produkty do potravního řetězce.</div>
  <div class="signs">
    <div class="sign">Razítko a podpis veterinárního lékaře</div>
    <div class="sign">Podpis chovatele / oprávněné osoby</div>
  </div>
</body>
</html>`;
}

export function openHtmlPrintWindow(html: string): boolean {
  if (typeof window === 'undefined') return false;
  const win = window.open('', '_blank', 'width=920,height=720');
  if (!win) return false;
  win.document.open();
  win.document.write(html);
  win.document.close();
  return true;
}

export function openClinicalReportPrintWindow(input: ClinicalReportPrintInput): boolean {
  return openHtmlPrintWindow(buildClinicalReportHtml(input));
}

export function openFoodAnimalTreatmentPrintWindow(input: ClinicalReportPrintInput): boolean {
  return openHtmlPrintWindow(buildFoodAnimalTreatmentRecordHtml(input));
}
