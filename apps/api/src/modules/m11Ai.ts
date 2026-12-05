import type { DatabaseSync } from 'node:sqlite';
import type { EventBus } from '@vet360/module-sdk';
import { applyCzechTypography } from '@vet360/shared-domain';
import {
  buildClinicalAdvice,
  parseDictationDeterministic,
  parseExternalClinicalRecord,
  parseStockIntakeText,
} from '@vet360/module-m11';
import { writeAuditLog } from '../db/connection.js';
import { requireClinicalStaff, sendJson, type ApiRouter } from '../router.js';
import { getPracticeModules } from '../routes/coreRoutes.js';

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
}
