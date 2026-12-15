import type {
  CopilotAlertItem,
  CopilotCalendarDraft,
  CopilotClinicalGuidance,
  CopilotIntent,
  CopilotMatchedPatientInfo,
  CopilotMatchedResource,
  CopilotResponse,
  CopilotVisitPrefill,
} from './types.js';

export interface CopilotClientRecord {
  id: string;
  displayName: string;
  phone?: string;
  gpsLat?: number;
  gpsLng?: number;
  address?: string;
  arrivalNote?: string;
}

export interface CopilotPatientRecord {
  id: string;
  uid: string;
  clientId: string;
  name: string;
  category: string;
  speciesCode: string;
  speciesName: string;
  isFoodProducing: boolean;
  clinicalAlerts: Array<{ severity: string; label: string; detail?: string }>;
  husbandryNotes?: string;
}

export interface CopilotVisitRecord {
  id: string;
  visitNumber: string;
  patientId: string;
  clientId: string;
  visitDate: string;
  diagnosisText: string;
  anamnesis: string;
  clinicalFindings: string;
  therapySummary: string;
  clientInstructions: string;
  prescriptions: Array<{
    medicineName: string;
    dosage: string;
    frequency: string;
    duration: string;
  }>;
}

export interface CopilotLedgerRecord {
  id: string;
  patientId: string;
  medicationName: string;
  quantity: number;
  unit: string;
  recordedAt: string;
  withdrawalEndMeat?: string;
  withdrawalEndMilk?: string;
  withdrawalEndEggs?: string;
}

export interface CopilotDocumentRecord {
  id: string;
  docNumber: string;
  docType: string;
  clientId: string;
  patientId?: string;
  totalGross: number;
  issuedAt: string;
}

export interface CopilotPhotoRecord {
  id: string;
  patientId: string;
  caption: string;
  takenAt: string;
}

export interface CopilotContextData {
  clients: CopilotClientRecord[];
  patients: CopilotPatientRecord[];
  visits: CopilotVisitRecord[];
  ledger: CopilotLedgerRecord[];
  documents: CopilotDocumentRecord[];
  photos: CopilotPhotoRecord[];
  now?: Date;
}

export function normalizeCz(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function tokenMatchesText(targetName: string, normalizedMsg: string): boolean {
  const words = normalizeCz(targetName)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !['sro', 'spol', 'jeho', 'nebo', 'kteri'].includes(w));
  if (words.length === 0) return false;
  return words.some((word) => {
    const stem = word.length >= 4 ? word.slice(0, word.length - 1) : word;
    const regex = new RegExp(`\\b${stem}[a-z0-9]*`, 'i');
    return regex.test(normalizedMsg);
  });
}

function normalizeLocalityNominative(raw: string): string {
  const words = raw.trim().split(/\s+/);
  const last = words[words.length - 1] ?? '';
  let normalizedLast = last;
  if (/ova$/i.test(last) && last.length >= 6) {
    normalizedLast = last.slice(0, -1); // Kořenova -> Kořenov, Benešova -> Benešov
  } else if (/ov[ěe]$/i.test(last) && last.length >= 6) {
    normalizedLast = last.slice(0, -1); // Kořenově -> Kořenov
  } else if (/ic[íi]ch$/i.test(last) && last.length >= 7) {
    normalizedLast = `${last.slice(0, -4)}ce`; // Hostomicích -> Hostomice
  }
  words[words.length - 1] = normalizedLast;
  return words.join(' ');
}

function extractLocalityText(message: string): string | undefined {
  const m =
    message.match(/\b(?:v|ve|do|na)\s+([A-ZÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ][a-záčďéěíňóřšťúůýž]+(?:\s+[A-ZÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ][a-záčďéěíňóřšťúůýž]+)?)/) ??
    message.match(/\b(?:lokalit[au]|míst[oě]|stáj[i]?)\s+([A-ZÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ][^,.;\n]{2,40})/i);
  return m ? normalizeLocalityNominative(m[1]) : undefined;
}

function extractSpokenOwnerName(message: string): string | undefined {
  const m = message.match(/\bu\s+(?:paní|pána|majitel(?:ky|e)?|chovatel(?:ky|e)?)?\s*([A-ZÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ][a-záčďéěíňóřšťúůýž]+(?:\s+[A-ZÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ][a-záčďéěíňóřšťúůýž]+)?)/);
  return m ? m[1].trim() : undefined;
}

function extractSpokenPatientName(message: string): string | undefined {
  const m = message.match(/\b(?:jménem|psa|pes|kočk[auy]|klisn[auy]|koně|kůň|pacient[a]?)\s+([A-ZÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ][a-záčďéěíňóřšťúůýž]{1,25})/);
  return m ? m[1].trim() : undefined;
}

function parseCalendarDateAndTime(message: string, now: Date): CopilotCalendarDraft | undefined {
  const norm = normalizeCz(message);
  const wantsSchedule =
    /\b(kalendar|naplanuj|zapis do|pojed|navstevu na)/.test(norm) ||
    (/\b(zitra|pozitri|pondeli|utery|streda|stred|ctvrtek|patek)\b/.test(norm) &&
      /\b(\d{1,2}[:.]\d{2}|odpoledne|rano|vecer)\b/.test(norm));

  if (!wantsSchedule) return undefined;

  const targetDate = new Date(now.getTime());
  if (norm.includes('pozitri')) {
    targetDate.setDate(targetDate.getDate() + 2);
  } else if (norm.includes('zitra')) {
    targetDate.setDate(targetDate.getDate() + 1);
  } else {
    const explicit = message.match(/(\d{1,2})\.\s*(\d{1,2})\.(?:\s*(20\d{2}))?/);
    if (explicit) {
      const day = Number(explicit[1]);
      const month = Number(explicit[2]) - 1;
      const year = explicit[3] ? Number(explicit[3]) : targetDate.getFullYear();
      targetDate.setFullYear(year, month, day);
    }
  }

  let hours = 9;
  let minutes = 0;
  const hhmm = message.match(/\b(?:v|ve|kolem|asi tak v)?\s*(\d{1,2})[:.](\d{2})\b/);
  if (hhmm) {
    hours = Number(hhmm[1]);
    minutes = Number(hhmm[2]);
    if (hours >= 1 && hours <= 7 && /\b(odpoledne|vecer)\b/.test(norm)) {
      hours += 12;
    }
  } else if (/\bpul\s+desate\b/.test(norm)) {
    hours = 9;
    minutes = 30;
  } else if (/\bpul\s+pate\b/.test(norm)) {
    hours = /\bodpoledne\b/.test(norm) ? 16 : 4;
    minutes = 30;
  }

  targetDate.setHours(hours, minutes, 0, 0);
  const endDate = new Date(targetDate.getTime() + 45 * 60_000);
  const urgent = /\b(nemocn|akutn|kolik|urgentn|teplot|krvac)/.test(norm);

  return {
    title: 'Výjezd (AI návrh)',
    startAt: targetDate.toISOString(),
    endAt: endDate.toISOString(),
    priority: urgent ? 'urgent' : 'normal',
  };
}

function buildDiagnosisFromSymptoms(norm: string): string {
  if (norm.includes('kasl') || norm.includes('kasle') || norm.includes('dychani') || norm.includes('chrap')) {
    return norm.includes('unav')
      ? 'Respirační onemocnění (kašel a únava)'
      : 'Onemocnění dýchacích cest (kašel)';
  }
  if (norm.includes('podlite oci') || norm.includes('oci') || norm.includes('spojiv')) {
    return 'Febrilní stav / překrvení spojivek a očí';
  }
  if (norm.includes('kolik')) return 'Kolikový syndrom';
  if (norm.includes('ucho') || norm.includes('uch') || norm.includes('usi')) return 'Otitis externa';
  if (norm.includes('kulh') || norm.includes('koncetin')) return 'Kulhání / ortopedické vyšetření';
  if (norm.includes('zvrac') || norm.includes('pruj')) return 'Akutní gastroenteritida';
  if (norm.includes('vakcin') || norm.includes('ockov')) return 'Preventivní vakcinace';
  return 'Terénní klinické vyšetření';
}

function buildGuidanceForContext(
  patient: CopilotPatientRecord | undefined,
  norm: string,
  tempC?: number
): { causes: string[]; steps: string[]; alerts: CopilotAlertItem[] } {
  const causes: string[] = [];
  const steps: string[] = [];
  const alerts: CopilotAlertItem[] = [];

  if (tempC !== undefined && (tempC >= 42 || tempC <= 34)) {
    alerts.push({
      severity: 'critical',
      title: `Nepravděpodobná tělesná teplota (${String(tempC).replace('.', ',')} °C)`,
      detail:
        tempC >= 42
          ? 'Teplota nad 42 °C je u savců nad běžným měřicím rozsahem / život ohrožující hypertermií. Nejprve přeměřte rektální teplotu kalibrovaným teploměrem.'
          : 'Extrémně nízká teplota – ověřte správné zavedení teploměru a hypotermii.',
    });
  } else if (tempC !== undefined && tempC >= 39.5) {
    alerts.push({
      severity: 'warning',
      title: `Zvýšená teplota (${String(tempC).replace('.', ',')} °C)`,
      detail: 'Prokazatelná febrilie – posuďte celkový stav, hydrataci a zánětlivá ložiska.',
    });
  }

  if (norm.includes('kasl') || norm.includes('kasle')) {
    causes.push(
      'Infekční laryngotracheitida (psincový kašel)',
      'Akutní bronchitida nebo bronchopneumonie',
      'Kardiální nebo parazitární původ kašle (vyloučit auskultací)'
    );
    steps.push(
      'Změřte rektální teplotu a proveďte důkladnou auskultaci srdce i plic.',
      'Posuďte tonus trachey (tracheální reflex) a prohmatněte submandibulární uzliny.',
      'U únave a horečky zvažte odběr krve (KO + CRP/biochemie) před nasazením terapie.'
    );
  } else if (norm.includes('podlite oci') || norm.includes('oci')) {
    causes.push(
      'Systemové infekční onemocnění s horečkou (např. leptospiróza, babesióza, virová infekce)',
      'Akutní bilaterální konjunktivitida, uveitida nebo hypertenze',
      'Hypertermie / tepelný stres nebo intoxikace'
    );
    steps.push(
      'Ověřte rektálně tělesnou teplotu a barvu všech sliznic (dásně, CRT, petechie).',
      'Vyšetřete oči na světloplachost, nitrooční tlak/bolestivost a fluoresceinový test při poranění rohovky.',
      'Odeberte krev na hematologii a rychlou biochemii (jaterní a ledvinné parametry).'
    );
  } else if (norm.includes('kolik')) {
    causes.push(
      'Spastická / plynová kolika',
      'Obstipace velkého kolonu',
      'Strangulační ileus / torze (nutno vyloučit včas)'
    );
    steps.push(
      'Změřte tepovou frekvenci, CRT, posuďte peristaltiku ve všech 4 kvadrantech.',
      'Proveďte rektální vyšetření a dle nálezu nazogastrickou sondáž.',
      'Ověřte oddíl IX pasu před podáním analgetik/NSAID.'
    );
  } else {
    causes.push(
      'Akutní zánětlivé nebo infekční onemocnění dle lokálního nálezu',
      'Reakce na předchozí zátěž či dietní chybu'
    );
    steps.push(
      'Zdokumentujte trias (teplota, tep, dech), stav hydratace a mízní uzliny.',
      'Porovnejte aktuální nález s předchozí návštěvou v sekci Klinická historie.'
    );
  }

  if (patient?.speciesCode === 'KOC') {
    steps.push('Pozor na lékovou bezpečnost koček: vyhněte se přípravkům s paracetamolem a permethrinem.');
  }

  return { causes, steps, alerts };
}

export function runDeterministicCopilot(
  input: {
    message: string;
    gpsLat?: number;
    gpsLng?: number;
    patientId?: string;
    clientId?: string;
  },
  ctxData: CopilotContextData
): CopilotResponse {
  const now = ctxData.now ?? new Date();
  const todayStr = now.toISOString().slice(0, 10);
  const message = input.message.trim();
  const norm = normalizeCz(message);

  // 1. GPS matching across clients
  let gpsNearest: { client: CopilotClientRecord; distanceKm: number } | undefined;
  if (typeof input.gpsLat === 'number' && typeof input.gpsLng === 'number') {
    for (const c of ctxData.clients) {
      if (typeof c.gpsLat === 'number' && typeof c.gpsLng === 'number') {
        const d = haversineKm(input.gpsLat, input.gpsLng, c.gpsLat, c.gpsLng);
        if (!gpsNearest || d < gpsNearest.distanceKm) {
          gpsNearest = { client: c, distanceKm: Math.round(d * 10) / 10 };
        }
      }
    }
  }

  // 2. Match explicit client & patient mentions in utterance
  let matchedClient: CopilotClientRecord | undefined;
  let clientMatchedByGps = false;

  for (const c of ctxData.clients) {
    if (tokenMatchesText(c.displayName, norm) || (c.address && tokenMatchesText(c.address, norm))) {
      matchedClient = c;
      break;
    }
  }

  if (!matchedClient && input.clientId) {
    matchedClient = ctxData.clients.find((c) => c.id === input.clientId);
  }

  if (!matchedClient && gpsNearest && gpsNearest.distanceKm <= 8) {
    matchedClient = gpsNearest.client;
    clientMatchedByGps = true;
  }

  let matchedPatient: CopilotPatientRecord | undefined;
  let patientMatchedBy: 'gps' | 'text' | 'context' = 'text';

  const patientPool = matchedClient
    ? ctxData.patients.filter((p) => p.clientId === matchedClient?.id)
    : ctxData.patients;

  const findPatientInPool = (pool: CopilotPatientRecord[]) =>
    pool.find((p) => {
      if (!tokenMatchesText(p.name, norm)) return false;
      if (/\bpsa|\bpes\b/.test(norm) && p.speciesCode !== 'PES' && pool.some((x) => x.speciesCode === 'PES')) {
        return false;
      }
      if (/\bkock/.test(norm) && p.speciesCode !== 'KOC' && pool.some((x) => x.speciesCode === 'KOC')) {
        return false;
      }
      return true;
    });

  matchedPatient = findPatientInPool(patientPool) ?? findPatientInPool(ctxData.patients);
  if (matchedPatient && !matchedClient) {
    matchedClient = ctxData.clients.find((c) => c.id === matchedPatient?.clientId);
  }

  if (!matchedPatient && input.patientId) {
    matchedPatient = ctxData.patients.find((p) => p.id === input.patientId);
    patientMatchedBy = 'context';
    if (matchedPatient && !matchedClient) {
      matchedClient = ctxData.clients.find((c) => c.id === matchedPatient?.clientId);
    }
  } else if (!matchedPatient && matchedClient && clientMatchedByGps) {
    const firstClientPatient = ctxData.patients.find((p) => p.clientId === matchedClient?.id);
    if (firstClientPatient) {
      matchedPatient = firstClientPatient;
      patientMatchedBy = 'gps';
    }
  }

  // 3. Past visits, meds & contraindications for matched patient
  const patientVisits = matchedPatient
    ? ctxData.visits
        .filter((v) => v.patientId === matchedPatient?.id)
        .sort((a, b) => b.visitDate.localeCompare(a.visitDate))
    : [];
  const patientLedger = matchedPatient
    ? ctxData.ledger
        .filter((l) => l.patientId === matchedPatient?.id)
        .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))
    : [];

  const priorMedications: CopilotMatchedPatientInfo['priorMedications'] = [];
  for (const v of patientVisits) {
    for (const rx of v.prescriptions) {
      priorMedications.push({
        medicineName: rx.medicineName,
        dosage: rx.dosage,
        date: v.visitDate.slice(0, 10),
        source: 'prescription',
      });
    }
  }
  for (const l of patientLedger) {
    const activeW =
      (l.withdrawalEndMeat && l.withdrawalEndMeat >= todayStr ? `Maso do ${l.withdrawalEndMeat}` : undefined) ??
      (l.withdrawalEndMilk && l.withdrawalEndMilk >= todayStr ? `Mléko do ${l.withdrawalEndMilk}` : undefined) ??
      (l.withdrawalEndEggs && l.withdrawalEndEggs >= todayStr ? `Vejce do ${l.withdrawalEndEggs}` : undefined);
    priorMedications.push({
      medicineName: l.medicationName,
      dosage: `${l.quantity} ${l.unit}`,
      date: l.recordedAt.slice(0, 10),
      source: 'ledger',
      activeWithdrawal: activeW,
    });
  }

  // 4. Parse vitals & guidance
  const tempMatch = message.match(/teplot[au]?\s*(?:je\s*)?([0-9]{2}(?:[.,][0-9])?)\s*(?:°?\s*C|stupňů|stupne|st\.)?/i);
  const parsedTemp = tempMatch ? Number(tempMatch[1].replace(',', '.')) : undefined;
  const guidanceData = buildGuidanceForContext(matchedPatient, norm, parsedTemp);
  const alerts: CopilotAlertItem[] = [...guidanceData.alerts];

  if (matchedPatient) {
    for (const al of matchedPatient.clinicalAlerts) {
      alerts.push({
        severity: al.severity === 'high' ? 'critical' : 'warning',
        title: `Klinické upozornění: ${al.label}`,
        detail: al.detail ?? 'Zohledněte při volbě léčiva a fixace pacienta.',
      });
    }
    if (matchedPatient.isFoodProducing) {
      alerts.push({
        severity: 'warning',
        title: 'Potravinové zvíře',
        detail: 'Ověřte ochranné lhůty a zakázané látky (např. fenylbutazon).',
      });
    }
  }

  for (const med of priorMedications) {
    if (med.activeWithdrawal) {
      alerts.push({
        severity: 'warning',
        title: `Aktivní ochranná lhůta (${med.medicineName})`,
        detail: `${med.activeWithdrawal}. Pozor na souběh dalších léčiv.`,
      });
    }
    if (
      norm.includes('penicilin') ||
      norm.includes('amoxicilin') ||
      norm.includes('synulox') ||
      norm.includes('clavaseptin')
    ) {
      if (matchedPatient?.clinicalAlerts.some((a) => normalizeCz(a.label).includes('penicilin'))) {
        alerts.push({
          severity: 'critical',
          title: 'Kontraindikace penicilinových ATB!',
          detail: `${matchedPatient.name} má zaznamenanou alergii na penicilin.`,
        });
      }
    }
    if (
      /nsaid|meloxidyl|meloxikam|metacam|rimadyl|karprofen/i.test(message) &&
      /nsaid|meloxidyl|metacam|ketofen|butagran/i.test(med.medicineName)
    ) {
      alerts.push({
        severity: 'warning',
        title: `Možná léková interakce NSAID (${med.medicineName})`,
        detail: `Pacient měl nedávno podané NSAID (${med.date}). Vyvarujte se zdvojení NSAID nebo kombinace s kortikoidy.`,
      });
    }
  }

  // 5. Intents
  const intents: CopilotIntent[] = [];
  const calendarDraft = parseCalendarDateAndTime(message, now);
  if (calendarDraft) {
    const loc = extractLocalityText(message) ?? matchedClient?.address;
    calendarDraft.clientId = matchedClient?.id;
    calendarDraft.patientId = matchedPatient?.id;
    calendarDraft.address = loc;
    const diagnosisShort = buildDiagnosisFromSymptoms(norm);
    calendarDraft.title = matchedPatient
      ? `Výjezd: ${matchedPatient.name}${loc ? ` (${loc})` : ''}`
      : loc
        ? `Výjezd: ${loc}`
        : calendarDraft.title;
    calendarDraft.description = `${diagnosisShort}. Diktát: ${message}`;
    intents.push('calendar_schedule');
  }

  const wantsDocs =
    /\b(otevr|ukaz|najd|dokument|faktur|uctenk|staj|kart|fotk|zaznam)/.test(norm);
  if (wantsDocs) intents.push('open_resource');

  const hasClinicalSignals =
    parsedTemp !== undefined ||
    /\b(priznak|nalez|anamnez|terapi|navrhuj|aplikov|podan|kasl|unaven|oci|kolik|kulh|ucho|diktuj|prohlidk|vysetren)/.test(
      norm
    );
  if (hasClinicalSignals) {
    intents.push('visit_dictation');
  }
  if (
    intents.length === 0 ||
    /\b(doporuc|co by to mohlo byt|co si o tom myslis|kontraindik|minule lek)/.test(norm)
  ) {
    intents.push('clinical_consult');
  }

  // 6. Visit Pre-fill extraction
  const spokenLocality = extractLocalityText(message);
  const spokenOwner = extractSpokenOwnerName(message);
  const spokenPatient = extractSpokenPatientName(message);

  const therapyMatch = message.match(/\b(?:navrhuji|aplikováno|podáno|nasazeno|terapie[:\s])\s+([^.;\n]+)/i);
  const latestVisit = patientVisits[0];
  const findingsParts: string[] = [];
  if (parsedTemp !== undefined) findingsParts.push(`Tělesná teplota ${String(parsedTemp).replace('.', ',')} °C`);
  if (norm.includes('kasl')) findingsParts.push('Kašel');
  if (norm.includes('unav')) findingsParts.push('Snížená aktivita / únava');
  if (norm.includes('podlite oci')) findingsParts.push('Překrvené (podlité) spojivky / oči');

  const visitPrefill: CopilotVisitPrefill | undefined =
    hasClinicalSignals || matchedPatient
      ? {
          patientId: matchedPatient?.id,
          clientId: matchedClient?.id,
          spokenPatientName: matchedPatient?.name ?? spokenPatient,
          spokenOwnerName: matchedClient?.displayName ?? spokenOwner,
          localityText: spokenLocality ?? matchedClient?.address,
          diagnosisText: buildDiagnosisFromSymptoms(norm),
          anamnesis: latestVisit
            ? `${message}\n[Navazuje na návštěvu ${latestVisit.visitDate.slice(0, 10)}: ${latestVisit.diagnosisText}]`
            : message,
          clinicalFindings:
            findingsParts.length > 0 ? findingsParts.join(', ').replace(/\.$/, '') + '.' : message,
          therapySummary: therapyMatch ? therapyMatch[1].trim() : '',
          clientInstructions:
            'Sledujte celkový stav, příjem tekutin a teplotu. Při zhoršení nás ihned kontaktujte.',
        }
      : undefined;

  // 7. Related Resources (Docs, Patients, Visits, Photos)
  const matchedResources: CopilotMatchedResource[] = [];
  if (matchedPatient) {
    matchedResources.push({
      kind: 'patient',
      id: matchedPatient.id,
      title: `Karta pacienta: ${matchedPatient.name} (${matchedPatient.speciesName})`,
      subtitle: `${matchedPatient.uid}${matchedClient ? ` · ${matchedClient.displayName}` : ''}`,
      patientId: matchedPatient.id,
      clientId: matchedPatient.clientId,
    });
  }
  for (const v of patientVisits.slice(0, 2)) {
    matchedResources.push({
      kind: 'visit',
      id: v.id,
      title: `Návštěva ${v.visitDate.slice(0, 10)}: ${v.diagnosisText}`,
      subtitle: v.therapySummary || v.anamnesis || v.visitNumber,
      patientId: v.patientId,
      clientId: v.clientId,
    });
  }
  const docMatches = ctxData.documents.filter((d) => {
    if (matchedPatient && d.patientId === matchedPatient.id) return true;
    if (matchedClient && d.clientId === matchedClient.id) return true;
    const cl = ctxData.clients.find((c) => c.id === d.clientId);
    return Boolean(cl && (tokenMatchesText(cl.displayName, norm) || (cl.address && tokenMatchesText(cl.address, norm))));
  });
  for (const doc of docMatches.slice(0, 3)) {
    const cl = ctxData.clients.find((c) => c.id === doc.clientId);
    matchedResources.push({
      kind: 'document',
      id: doc.id,
      title: `Doklad ${doc.docNumber} (${Math.round(doc.totalGross)} Kč)`,
      subtitle: `${doc.issuedAt.slice(0, 10)}${cl ? ` · ${cl.displayName}` : ''}`,
      clientId: doc.clientId,
      patientId: doc.patientId,
    });
  }
  const photoMatches = ctxData.photos.filter(
    (ph) =>
      (matchedPatient && ph.patientId === matchedPatient.id) ||
      ctxData.patients.some((p) => p.id === ph.patientId && tokenMatchesText(p.name, norm))
  );
  if (photoMatches.length > 0) {
    matchedResources.push({
      kind: 'photo',
      id: photoMatches[0].id,
      title: `Fotodokumentace (${photoMatches.length})`,
      subtitle: `Poslední: ${photoMatches[0].caption}`,
      patientId: photoMatches[0].patientId,
    });
  }

  // 8. Build concise natural Czech reply
  const replySegments: string[] = [];
  if (matchedPatient) {
    const gpsSuffix =
      clientMatchedByGps && gpsNearest
        ? ` (nalezeno podle GPS · ${gpsNearest.distanceKm} km)`
        : '';
    replySegments.push(
      `Našel jsem pacienta **${matchedPatient.name}** (${matchedPatient.speciesName}${matchedClient ? `, majitel ${matchedClient.displayName}` : ''})${gpsSuffix}.`
    );
  } else if (spokenPatient || spokenOwner || spokenLocality) {
    const parts = [
      spokenPatient ? `pacient ${spokenPatient}` : null,
      spokenOwner ? `majitel ${spokenOwner}` : null,
      spokenLocality ? `lokalita ${spokenLocality}` : null,
    ].filter(Boolean);
    replySegments.push(
      `V databázi zatím nemám přesnou shodu pro (${parts.join(', ')}), ale připravil jsem zápis do návštěvy s těmito údaji.`
    );
  }

  if (latestVisit) {
    replySegments.push(
      `Poslední návštěva (${latestVisit.visitDate.slice(0, 10)}): ${latestVisit.diagnosisText}. Terapie: ${latestVisit.therapySummary || 'neuvedena'}.`
    );
  }
  if (priorMedications.length > 0) {
    const topMeds = priorMedications
      .slice(0, 3)
      .map((m) => `${m.medicineName} (${m.date})`)
      .join(', ');
    replySegments.push(`Historicky podaná léčiva: ${topMeds}.`);
  }
  if (alerts.some((a) => a.severity === 'critical')) {
    replySegments.push(
      `Pozor: ${alerts.find((a) => a.severity === 'critical')?.title}!`
    );
  }
  if (calendarDraft) {
    replySegments.push(`Připravil jsem také zápis do kalendáře (${calendarDraft.title}).`);
  }
  if (replySegments.length === 0) {
    replySegments.push('Diktát jsem zpracoval a připravil návrh klinického postupu.');
  }

  const matchedPatientInfo: CopilotMatchedPatientInfo | undefined = matchedPatient
    ? {
        id: matchedPatient.id,
        uid: matchedPatient.uid,
        name: matchedPatient.name,
        speciesCode: matchedPatient.speciesCode,
        speciesName: matchedPatient.speciesName,
        category: matchedPatient.category,
        isFoodProducing: matchedPatient.isFoodProducing,
        clientId: matchedClient?.id,
        ownerName: matchedClient?.displayName,
        locality: matchedClient?.address ?? spokenLocality,
        matchedBy: clientMatchedByGps ? 'gps' : patientMatchedBy,
        gpsDistanceKm: gpsNearest?.client.id === matchedClient?.id ? gpsNearest?.distanceKm : undefined,
        clinicalAlerts: matchedPatient.clinicalAlerts,
        priorVisitCount: patientVisits.length,
        latestVisitSummary: latestVisit
          ? `${latestVisit.visitDate.slice(0, 10)} · ${latestVisit.diagnosisText}${latestVisit.anamnesis ? ` — ${latestVisit.anamnesis}` : ''}`
          : undefined,
        priorMedications,
      }
    : undefined;

  const guidance: CopilotClinicalGuidance = {
    possibleCauses: guidanceData.causes,
    recommendedSteps: guidanceData.steps,
  };

  return {
    source: 'deterministic-fallback',
    intents,
    reply: replySegments.join(' '),
    matchedPatient: matchedPatientInfo,
    gpsContext:
      typeof input.gpsLat === 'number' && typeof input.gpsLng === 'number'
        ? {
            lat: input.gpsLat,
            lng: input.gpsLng,
            nearestClientId: gpsNearest?.client.id,
            nearestClientName: gpsNearest?.client.displayName,
            nearestDistanceKm: gpsNearest?.distanceKm,
          }
        : undefined,
    visitPrefill,
    calendarDraft,
    matchedResources,
    alerts,
    clinicalGuidance: guidance,
  };
}
