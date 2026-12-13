import type { DatabaseSync } from 'node:sqlite';
import type { EventBus } from '@vet360/module-sdk';
import { applyCzechTypography } from '@vet360/shared-domain';
import {
  buildClinicalAdvice,
  parseDictationDeterministic,
  parseExternalClinicalRecord,
  parseLabReportText,
  parseStockIntakeText,
  runDeterministicCopilot,
  type CopilotContextData,
  type CopilotDocumentRecord,
  type CopilotLedgerRecord,
  type CopilotPhotoRecord,
  type CopilotRequest,
  type CopilotVisitRecord,
} from '@vet360/module-m11';
import { writeAuditLog } from '../db/connection.js';
import { requireClinicalStaff, sendJson, type ApiRouter } from '../router.js';
import { getPracticeModules } from '../routes/coreRoutes.js';

function hasTable(db: DatabaseSync, tableName: string): boolean {
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(tableName) as { name?: string } | undefined;
  return Boolean(row?.name);
}

function formatClientAddrJson(rawJson: unknown): string {
  if (typeof rawJson !== 'string' || !rawJson) return '';
  try {
    const a = JSON.parse(rawJson) as { street?: string; city?: string; zip?: string };
    return [a.street, [a.zip, a.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  } catch {
    return '';
  }
}

export function registerM11Module(
  db: DatabaseSync,
  _bus: EventBus,
  router: ApiRouter
): void {
  function checkM11Enabled(practiceId: string, res: any): boolean {
    const flags = getPracticeModules(db, practiceId);
    if (!flags.M11) {
      sendJson(res, 403, { error: 'Modul M11 (AI asistent) je pro tuto praxi vypnutý.' });
      return false;
    }
    return true;
  }

  router.add('POST', '/api/v1/m11/extract-dictation', async (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s || !checkM11Enabled(s.practiceId, ctx.res)) return;
    const b = (ctx.body ?? {}) as { transcript?: string };
    if (!b.transcript?.trim()) {
      return sendJson(ctx.res, 400, { error: 'Text diktátu je povinný.' });
    }

    const geminiKey = process.env.GEMINI_API_KEY;
    if (geminiKey) {
      try {
        const resp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: AbortSignal.timeout(8000),
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    {
                      text: `Vytěž z veterinárního diktátu JSON se strukturovanými poli anamnesis, clinicalFindings, diagnosisText, therapySummary, clientInstructions, suggestedBatchNumber, suggestedQuantity, warnings: ${b.transcript}`,
                    },
                  ],
                },
              ],
              generationConfig: { responseMimeType: 'application/json' },
            }),
          }
        );
        if (resp.ok) {
          const data = (await resp.json()) as any;
          const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (text) {
            const parsed = JSON.parse(text);
            return sendJson(ctx.res, 200, { source: 'gemini-live', warnings: [], ...parsed });
          }
        }
      } catch {
        // Fallback to deterministic parser when offline / timeout
      }
    }

    const draft = parseDictationDeterministic(b.transcript);
    writeAuditLog(ctx.db, {
      practiceId: s.practiceId,
      actorUserId: s.userId,
      actorName: s.fullName,
      entityType: 'ai_dictation',
      entityId: s.practiceId,
      action: 'AI_EXTRACT_DICTATION',
      summary: 'AI vytěžení návrhu návštěvy z diktátu (ke schválení lékařkou).',
    });
    sendJson(ctx.res, 200, draft);
  });

  router.add('POST', '/api/v1/m11/scan-stock-intake', (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s || !checkM11Enabled(s.practiceId, ctx.res)) return;
    const b = (ctx.body ?? {}) as { rawText?: string };
    if (!b.rawText?.trim()) {
      return sendJson(ctx.res, 400, { error: 'Zadejte text z krabičky nebo dodacího listu.' });
    }

    const parsed = parseStockIntakeText(b.rawText);
    const findPrep = ctx.db.prepare(
      `SELECT preparation_id, name, registration_number FROM uskvbl_preparations WHERE LOWER(name) LIKE ? LIMIT 1`
    );

    const enriched = parsed.map((item) => {
      const firstWord = item.medicationQuery.split(/\s+/)[0]?.toLowerCase() ?? '';
      const match = firstWord
        ? (findPrep.get(`%${firstWord}%`) as
            | { preparation_id: string; name: string; registration_number: string | null }
            | undefined)
        : undefined;
      return {
        ...item,
        matchedUskvblName: match?.name,
        matchedUskvblId: match?.preparation_id,
        registrationNumber: match?.registration_number ?? undefined,
      };
    });

    sendJson(ctx.res, 200, { items: enriched });
  });

  router.add('POST', '/api/v1/m11/import-external-record', (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s || !checkM11Enabled(s.practiceId, ctx.res)) return;
    const b = (ctx.body ?? {}) as { rawText?: string };
    if (!b.rawText?.trim()) {
      return sendJson(ctx.res, 400, { error: 'Text zprávy je povinný.' });
    }
    sendJson(ctx.res, 200, parseExternalClinicalRecord(b.rawText));
  });

  router.add('POST', '/api/v1/m11/clinical-advice', (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s || !checkM11Enabled(s.practiceId, ctx.res)) return;
    const b = (ctx.body ?? {}) as { speciesCode?: string; symptoms?: string };
    sendJson(ctx.res, 200, buildClinicalAdvice(b.speciesCode ?? 'PES', b.symptoms ?? ''));
  });

  router.add('POST', '/api/v1/m11/polish-text', async (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s || !checkM11Enabled(s.practiceId, ctx.res)) return;
    const b = (ctx.body ?? {}) as { text?: string; fieldLabel?: string };
    if (!b.text?.trim()) {
      return sendJson(ctx.res, 400, { error: 'Text k úpravě je povinný.' });
    }

    const geminiKey = process.env.GEMINI_API_KEY;
    if (geminiKey) {
      try {
        const resp = await fetch(
          `https://generativelanguage.googleapis.com/api/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: AbortSignal.timeout(8000),
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    {
                      text: `Uprav tento nadiktovaný český veterinární text pro pole "${b.fieldLabel ?? 'klinická poznámka'}" do čisté odborné češtiny (doplň diakritiku, interpunkci a formátování bez vymýšlení či změny klinických faktů, dávek nebo naměřených hodnot). Vrať pouze čistý text:\n\n${b.text}`,
                    },
                  ],
                },
              ],
            }),
          }
        );
        if (resp.ok) {
          const data = (await resp.json()) as any;
          const aiText = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
          if (aiText) {
            return sendJson(ctx.res, 200, {
              polishedText: applyCzechTypography(aiText),
              source: 'gemini-live',
            });
          }
        }
      } catch {
        // fallback below
      }
    }

    let cleaned = b.text.replace(/\r\n/g, '\n');
    cleaned = cleaned.replace(/(^|\s)(?:ehm+|hmm+|éé+|aaa+)(?=\s|[.,?!:]|$)/gi, '$1');
    cleaned = cleaned.replace(/(^|\s)(?:nový\s+odstavec|novy\s+odstavec)(?=\s|[.,?!:]|$)/gi, '\n\n');
    cleaned = cleaned.replace(/(^|\s)(?:nový\s+řádek|novy\s+radek)(?=\s|[.,?!:]|$)/gi, '\n');
    cleaned = cleaned.replace(/(^|\s)(?:tečka|tecka)(?=\s|[.,?!:]|$)/gi, '.');
    cleaned = cleaned.replace(/(^|\s)(?:čárka|carka)(?=\s|[.,?!:]|$)/gi, ',');
    cleaned = cleaned.replace(/(^|\s)(?:otazník|otaznik)(?=\s|[.,?!:]|$)/gi, '?');
    cleaned = cleaned.replace(/(^|\s)(?:vykřičník|vykricnik)(?=\s|[.,?!:]|$)/gi, '!');
    cleaned = cleaned.replace(/(^|\s)(?:dvojtečka|dvojtecka)(?=\s|[.,?!:]|$)/gi, ':');
    cleaned = cleaned.replace(
      /\bteplota\s+(\d{2})[.,](\d)\b(?!\s*°?\s*[Cc])/gi,
      (_m, whole, dec) => `teplota ${whole},${dec} °C`
    );

    const formatted = cleaned
      .split('\n')
      .map((line) => {
        let l = line
          .replace(/[ \t]+/g, ' ')
          .replace(/\s+([.,?!:])/g, '$1')
          .replace(/([?!:])(?=[A-Za-zÀ-ž0-9])/g, '$1 ')
          .replace(/([.,])(?=[A-Za-zÀ-ž])/g, '$1 ')
          .replace(/(?<!\d)([.,])(?=\d)/g, '$1 ')
          .trim();
        if (!l) return '';
        l = l.replace(/^([a-záčďéěíňóřšťúůýž])/, (c) => c.toUpperCase());
        l = l.replace(/([.!?]\s+)([a-záčďéěíňóřšťúůýž])/g, (_m, s1, ch) => `${s1}${ch.toUpperCase()}`);
        if (l.includes(' ') && !/[.!?]$/.test(l)) l = `${l}.`;
        return applyCzechTypography(l);
      })
      .join('\n')
      .trim();

    sendJson(ctx.res, 200, {
      polishedText: formatted,
      source: 'deterministic-fallback',
    });
  });

  router.add('POST', '/api/v1/m11/copilot', async (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s || !checkM11Enabled(s.practiceId, ctx.res)) return;
    const b = (ctx.body ?? {}) as CopilotRequest;
    if (!b.message?.trim() && (b.gpsLat === undefined || b.gpsLng === undefined)) {
      return sendJson(ctx.res, 400, { error: 'Zadejte příkaz, nadiktujte zprávu nebo předejte GPS polohu.' });
    }

    const clientRows = ctx.db
      .prepare('SELECT id, display_name, phone, gps_lat, gps_lng, billing_address_json, field_address_json, arrival_note FROM clients WHERE practice_id = ? AND is_active = 1')
      .all(s.practiceId) as Array<Record<string, unknown>>;

    const patientRows = ctx.db
      .prepare('SELECT id, uid, client_id, name, category, species_code, species_name, is_food_producing, clinical_alerts_json, husbandry_notes FROM patients WHERE practice_id = ? AND is_active = 1')
      .all(s.practiceId) as Array<Record<string, unknown>>;

    let visits: CopilotVisitRecord[] = [];
    if (hasTable(ctx.db, 'visits')) {
      const visitRows = ctx.db
        .prepare('SELECT id, visit_number, patient_id, client_id, visit_date, diagnosis_text, anamnesis, clinical_findings, therapy_summary, client_instructions FROM visits WHERE practice_id = ? ORDER BY visit_date DESC LIMIT 120')
        .all(s.practiceId) as Array<Record<string, unknown>>;
      const hasRx = hasTable(ctx.db, 'visit_prescriptions');
      const rxStmt = hasRx
        ? ctx.db.prepare('SELECT medicine_name, dosage, frequency, duration FROM visit_prescriptions WHERE visit_id = ?')
        : null;
      visits = visitRows.map((v) => {
        const rxs = rxStmt ? (rxStmt.all(String(v.id)) as Array<Record<string, unknown>>) : [];
        return {
          id: String(v.id),
          visitNumber: String(v.visit_number),
          patientId: String(v.patient_id),
          clientId: String(v.client_id),
          visitDate: String(v.visit_date),
          diagnosisText: String(v.diagnosis_text),
          anamnesis: String(v.anamnesis ?? ''),
          clinicalFindings: String(v.clinical_findings ?? ''),
          therapySummary: String(v.therapy_summary ?? ''),
          clientInstructions: String(v.client_instructions ?? ''),
          prescriptions: rxs.map((x) => ({
            medicineName: String(x.medicine_name),
            dosage: String(x.dosage ?? ''),
            frequency: String(x.frequency ?? ''),
            duration: String(x.duration ?? ''),
          })),
        };
      });
    }

    let ledger: CopilotLedgerRecord[] = [];
    if (hasTable(ctx.db, 'medication_ledger')) {
      const lRows = ctx.db
        .prepare('SELECT id, patient_id, medication_name, quantity, unit, recorded_at, withdrawal_end_meat, withdrawal_end_milk, withdrawal_end_eggs FROM medication_ledger WHERE practice_id = ? ORDER BY recorded_at DESC LIMIT 120')
        .all(s.practiceId) as Array<Record<string, unknown>>;
      ledger = lRows.map((l) => ({
        id: String(l.id),
        patientId: String(l.patient_id),
        medicationName: String(l.medication_name),
        quantity: Number(l.quantity ?? 0),
        unit: String(l.unit ?? 'ks'),
        recordedAt: String(l.recorded_at),
        withdrawalEndMeat: l.withdrawal_end_meat ? String(l.withdrawal_end_meat) : undefined,
        withdrawalEndMilk: l.withdrawal_end_milk ? String(l.withdrawal_end_milk) : undefined,
        withdrawalEndEggs: l.withdrawal_end_eggs ? String(l.withdrawal_end_eggs) : undefined,
      }));
    }

    let documents: CopilotDocumentRecord[] = [];
    if (hasTable(ctx.db, 'billing_documents')) {
      const dRows = ctx.db
        .prepare('SELECT id, doc_number, doc_type, client_id, patient_id, total_gross, issued_at FROM billing_documents WHERE practice_id = ? ORDER BY issued_at DESC LIMIT 80')
        .all(s.practiceId) as Array<Record<string, unknown>>;
      documents = dRows.map((d) => ({
        id: String(d.id),
        docNumber: String(d.doc_number),
        docType: String(d.doc_type),
        clientId: String(d.client_id),
        patientId: d.patient_id ? String(d.patient_id) : undefined,
        totalGross: Number(d.total_gross ?? 0),
        issuedAt: String(d.issued_at),
      }));
    }

    let photos: CopilotPhotoRecord[] = [];
    if (hasTable(ctx.db, 'patient_photos')) {
      const pRows = ctx.db
        .prepare('SELECT id, patient_id, caption, taken_at FROM patient_photos WHERE practice_id = ? ORDER BY taken_at DESC LIMIT 80')
        .all(s.practiceId) as Array<Record<string, unknown>>;
      photos = pRows.map((ph) => ({
        id: String(ph.id),
        patientId: String(ph.patient_id),
        caption: String(ph.caption ?? 'Fotografie'),
        takenAt: String(ph.taken_at),
      }));
    }

    const ctxData: CopilotContextData = {
      clients: clientRows.map((c) => ({
        id: String(c.id),
        displayName: String(c.display_name),
        phone: c.phone ? String(c.phone) : undefined,
        gpsLat: typeof c.gps_lat === 'number' ? c.gps_lat : undefined,
        gpsLng: typeof c.gps_lng === 'number' ? c.gps_lng : undefined,
        address:
          formatClientAddrJson(c.field_address_json) ||
          formatClientAddrJson(c.billing_address_json),
        arrivalNote: c.arrival_note ? String(c.arrival_note) : undefined,
      })),
      patients: patientRows.map((p) => {
        let alerts: Array<{ severity: string; label: string; detail?: string }> = [];
        try {
          alerts = JSON.parse(String(p.clinical_alerts_json ?? '[]'));
        } catch {
          alerts = [];
        }
        return {
          id: String(p.id),
          uid: String(p.uid),
          clientId: String(p.client_id),
          name: String(p.name),
          category: String(p.category),
          speciesCode: String(p.species_code),
          speciesName: String(p.species_name),
          isFoodProducing: Boolean(p.is_food_producing),
          clinicalAlerts: alerts,
          husbandryNotes: p.husbandry_notes ? String(p.husbandry_notes) : undefined,
        };
      }),
      visits,
      ledger,
      documents,
      photos,
    };

    const result = runDeterministicCopilot(
      {
        message: b.message?.trim() || 'Jsem na místě u pacienta, zkontroluj GPS a historii.',
        gpsLat: b.gpsLat,
        gpsLng: b.gpsLng,
        patientId: b.patientId,
        clientId: b.clientId,
      },
      ctxData
    );

    const geminiKey = process.env.GEMINI_API_KEY;
    if (geminiKey && b.message?.trim()) {
      try {
        const resp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: AbortSignal.timeout(8000),
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    {
                      text: `Jsi veterinární kopilot Vet360. Odpověz stručně a odborně česky ve formátu JSON { reply, diagnosisText, anamnesis, clinicalFindings, therapySummary, possibleCauses: string[], recommendedSteps: string[] }. Nikdy si nevymýšlej léky z historie ani alergie – opírej se pouze o zadaný kontext.\n\nZpráva lékařky: ${b.message}\n\nNalezený pacient: ${JSON.stringify(result.matchedPatient ?? null)}\nUpozornění: ${JSON.stringify(result.alerts)}`,
                    },
                  ],
                },
              ],
              generationConfig: { responseMimeType: 'application/json' },
            }),
          }
        );
        if (resp.ok) {
          const data = (await resp.json()) as any;
          const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (raw) {
            const parsed = JSON.parse(raw) as Partial<{
              reply: string;
              diagnosisText: string;
              anamnesis: string;
              clinicalFindings: string;
              therapySummary: string;
              possibleCauses: string[];
              recommendedSteps: string[];
            }>;
            result.source = 'gemini-live';
            if (parsed.reply) result.reply = parsed.reply;
            if (result.visitPrefill) {
              if (parsed.diagnosisText) result.visitPrefill.diagnosisText = parsed.diagnosisText;
              if (parsed.anamnesis) result.visitPrefill.anamnesis = parsed.anamnesis;
              if (parsed.clinicalFindings) result.visitPrefill.clinicalFindings = parsed.clinicalFindings;
              if (parsed.therapySummary) result.visitPrefill.therapySummary = parsed.therapySummary;
            }
            if (Array.isArray(parsed.possibleCauses) && parsed.possibleCauses.length > 0 && result.clinicalGuidance) {
              result.clinicalGuidance.possibleCauses = parsed.possibleCauses;
            }
            if (Array.isArray(parsed.recommendedSteps) && parsed.recommendedSteps.length > 0 && result.clinicalGuidance) {
              result.clinicalGuidance.recommendedSteps = parsed.recommendedSteps;
            }
          }
        }
      } catch {
        // deterministic result remains intact offline
      }
    }

    if (b.executeCalendar && result.calendarDraft) {
      const evId = `cal_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const nowIso = new Date().toISOString();
      ctx.db
        .prepare(
          `INSERT INTO calendar_events
           (id, practice_id, layer, title, description, start_at, end_at, all_day, client_id, patient_id, location_id, assigned_user_id, priority, status, event_kind, include_in_route, address, sync_source, created_at)
           VALUES (?, ?, 'vet_work', ?, ?, ?, ?, 0, ?, ?, 'loc_van', ?, ?, 'scheduled', 'field_visit', 1, ?, 'vet360', ?)`
        )
        .run(
          evId,
          s.practiceId,
          result.calendarDraft.title,
          result.calendarDraft.description ?? null,
          result.calendarDraft.startAt,
          result.calendarDraft.endAt,
          result.calendarDraft.clientId ?? null,
          result.calendarDraft.patientId ?? null,
          s.userId,
          result.calendarDraft.priority,
          result.calendarDraft.address ?? null,
          nowIso
        );
      result.calendarDraft.savedEventId = evId;
    }

    writeAuditLog(ctx.db, {
      practiceId: s.practiceId,
      actorUserId: s.userId,
      actorName: s.fullName,
      entityType: 'ai_copilot',
      entityId: result.matchedPatient?.id ?? s.practiceId,
      action: 'AI_COPILOT_COMMAND',
      summary: `AI kopilot (${result.intents.join(', ')}): ${(b.message ?? '').slice(0, 80)}`,
    });

    sendJson(ctx.res, 200, result);
  });

  // Grounded Lab Report Reader (Laboklin / Vetlab / hematology & biochemistry)
  router.add('POST', '/api/v1/m11/parse-lab-report', async (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s || !checkM11Enabled(s.practiceId, ctx.res)) return;
    const b = (ctx.body ?? {}) as { rawText?: unknown };
    if (typeof b.rawText !== 'string' || !b.rawText.trim()) {
      return sendJson(ctx.res, 400, { error: 'Vložte prosím text laboratorní zprávy.' });
    }
    const rawText = b.rawText;
    const fallback = parseLabReportText(rawText);
    const geminiKey = process.env.GEMINI_API_KEY;
    if (geminiKey) {
      try {
        const resp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: AbortSignal.timeout(8000),
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    {
                      text: `Vytěž laboratorní parametry z veterinární zprávy do JSON { parameters: [{ analyte, value, unit, refRange, status: "low"|"normal"|"high", sourceQuote, confidence: "high"|"medium"|"low", needsReview }], clinicalSummary, warnings }. Každou hodnotu podlož přesnou doslovnou citací řádku v sourceQuote: ${rawText}`,
                    },
                  ],
                },
              ],
              generationConfig: { responseMimeType: 'application/json' },
            }),
          }
        );
        if (resp.ok) {
          const data = (await resp.json()) as any;
          const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (text) {
            const parsed = JSON.parse(text);
            if (Array.isArray(parsed?.parameters)) {
              const sanitized = parsed.parameters
                .map((p: any) => {
                  const analyte = typeof p?.analyte === 'string' ? p.analyte.trim() : '';
                  const value = Number(p?.value);
                  const quote = typeof p?.sourceQuote === 'string' ? p.sourceQuote.trim() : '';
                  const isGrounded = quote.length > 0 && rawText.includes(quote);
                  if (!analyte || !Number.isFinite(value) || !isGrounded) return null;
                  const status: 'low' | 'normal' | 'high' =
                    p?.status === 'low' || p?.status === 'high' ? p.status : 'normal';
                  const confidence: 'high' | 'medium' | 'low' =
                    p?.confidence === 'high' || p?.confidence === 'medium' || p?.confidence === 'low'
                      ? p.confidence
                      : 'medium';
                  return {
                    analyte,
                    value,
                    unit: typeof p?.unit === 'string' && p.unit.trim() ? p.unit.trim() : '',
                    refRange: typeof p?.refRange === 'string' ? p.refRange.trim() : '—',
                    status,
                    sourceQuote: quote,
                    confidence,
                    needsReview: Boolean(p?.needsReview) || status !== 'normal' || confidence !== 'high',
                  };
                })
                .filter((x: unknown): x is NonNullable<typeof x> => Boolean(x));

              if (sanitized.length > 0) {
                const abnormalCount = sanitized.filter((p: any) => p.status !== 'normal').length;
                return sendJson(ctx.res, 200, {
                  source: 'gemini-live',
                  parameters: sanitized,
                  abnormalCount,
                  clinicalSummary:
                    typeof parsed.clinicalSummary === 'string' && parsed.clinicalSummary.trim()
                      ? parsed.clinicalSummary
                      : fallback.clinicalSummary,
                  warnings: Array.isArray(parsed.warnings) && parsed.warnings.length > 0
                    ? parsed.warnings.map((w: unknown) => String(w))
                    : fallback.warnings,
                });
              }
            }
          }
        }
      } catch {
        // Fallback deterministically when Gemini is unavailable
      }
    }

    sendJson(ctx.res, 200, fallback);
  });
}
