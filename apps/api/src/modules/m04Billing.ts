import type { DatabaseSync } from 'node:sqlite';
import type { EventBus } from '@vet360/module-sdk';
import { buildIsdocXml } from '@vet360/module-m04';
import {
  buildCzechSpaydQr,
  calculateDocumentTotals,
  type LineItemInput,
} from '@vet360/shared-domain';
import { writeAuditLog } from '../db/connection.js';
import { requireAuth, requireClinicalStaff, requireStaff, sendJson, type ApiRouter } from '../router.js';
import { getPracticeModules } from '../routes/coreRoutes.js';

export function ensureM04Schema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS documents (
      id TEXT PRIMARY KEY,
      practice_id TEXT NOT NULL,
      doc_type TEXT NOT NULL,
      doc_number TEXT NOT NULL,
      variable_symbol TEXT NOT NULL,
      client_id TEXT NOT NULL,
      patient_id TEXT,
      visit_id TEXT,
      items_json TEXT NOT NULL,
      total_net REAL NOT NULL,
      total_vat REAL NOT NULL,
      total_gross REAL NOT NULL,
      payment_method TEXT NOT NULL,
      is_contact_payment INTEGER NOT NULL DEFAULT 1,
      eet_status TEXT NOT NULL,
      eet_receipt_id TEXT,
      spayd_qr TEXT NOT NULL,
      due_date TEXT,
      paid_at TEXT,
      bank_match_status TEXT NOT NULL,
      issued_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS bank_transactions (
      id TEXT PRIMARY KEY,
      practice_id TEXT NOT NULL,
      variable_symbol TEXT NOT NULL,
      amount_czk REAL NOT NULL,
      counterparty_name TEXT,
      booked_at TEXT NOT NULL,
      matched_document_id TEXT
    );
  `);
}

export function seedM04DemoData(db: DatabaseSync): void {
  const cnt = db.prepare('SELECT COUNT(*) AS cnt FROM documents').get() as { cnt: number };
  if (cnt.cnt > 0) return;

  const now = new Date().toISOString();
  const items: LineItemInput[] = [
    { code: 'VYJ-P1', name: 'Výjezd v terénu – pásmo 1', itemType: 'VISIT_FEE', quantity: 1, unit: 'výjezd', unitPriceNet: 450, vatRate: 21 },
    { code: 'VYK-01', name: 'Klinické vyšetření pacienta', itemType: 'PROCEDURE', quantity: 1, unit: 'úkon', unitPriceNet: 550, vatRate: 21 },
  ];
  const totals = calculateDocumentTotals(items, true);
  const spayd = buildCzechSpaydQr({
    iban: 'CZ6508000000192000145399',
    amountCzk: totals.totalGross,
    variableSymbol: '202600001',
    message: 'FAK-2026-00001',
  });

  db.prepare(
    `INSERT INTO documents
     (id, practice_id, doc_type, doc_number, variable_symbol, client_id, patient_id, visit_id, items_json, total_net, total_vat, total_gross, payment_method, is_contact_payment, eet_status, eet_receipt_id, spayd_qr, due_date, paid_at, bank_match_status, issued_at)
     VALUES (?, ?, 'invoice', ?, ?, 'cli_1', 'pat_1', null, ?, ?, ?, ?, 'bank_transfer', 0, 'skipped_non_contact', null, ?, ?, null, 'unmatched', ?)`
  ).run(
    'doc_1',
    'prac_jana',
    'FAK-2026-00001',
    '202600001',
    JSON.stringify(items),
    totals.totalNet,
    totals.totalVat,
    totals.totalGross,
    spayd,
    '2026-12-18',
    now
  );
}

function mapDocRow(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    practiceId: String(r.practice_id),
    docType: String(r.doc_type),
    docNumber: String(r.doc_number),
    variableSymbol: String(r.variable_symbol),
    clientId: String(r.client_id),
    patientId: r.patient_id ? String(r.patient_id) : undefined,
    visitId: r.visit_id ? String(r.visit_id) : undefined,
    items: JSON.parse(String(r.items_json)),
    totalNet: Number(r.total_net),
    totalVat: Number(r.total_vat),
    totalGross: Number(r.total_gross),
    paymentMethod: String(r.payment_method),
    isContactPayment: Boolean(r.is_contact_payment),
    eetStatus: String(r.eet_status),
    eetReceiptId: r.eet_receipt_id ? String(r.eet_receipt_id) : undefined,
    spaydQr: String(r.spayd_qr),
    dueDate: r.due_date ? String(r.due_date) : undefined,
    paidAt: r.paid_at ? String(r.paid_at) : undefined,
    bankMatchStatus: String(r.bank_match_status),
    issuedAt: String(r.issued_at),
  };
}

export function registerM04Module(
  db: DatabaseSync,
  bus: EventBus,
  router: ApiRouter
): void {
  ensureM04Schema(db);
  seedM04DemoData(db);

  function checkM04Enabled(practiceId: string, res: any): boolean {
    const flags = getPracticeModules(db, practiceId);
    if (!flags.M04) {
      sendJson(res, 403, { error: 'Modul M04 (Fakturace a EET 2.0) je pro tuto praxi vypnutý.' });
      return false;
    }
    return true;
  }

  router.add('GET', '/api/v1/m04/documents', (ctx) => {
    const s = requireAuth(ctx);
    if (!s || !checkM04Enabled(s.practiceId, ctx.res)) return;
    const clientIdFilter = ctx.query.get('clientId')?.trim();
    const patientIdFilter = ctx.query.get('patientId')?.trim();
    let rows: Array<Record<string, unknown>>;
    if (s.role === 'client_portal') {
      rows = patientIdFilter
        ? (ctx.db
            .prepare(
              'SELECT * FROM documents WHERE practice_id = ? AND client_id = ? AND patient_id = ? ORDER BY issued_at DESC'
            )
            .all(s.practiceId, s.clientId ?? '', patientIdFilter) as Array<Record<string, unknown>>)
        : (ctx.db
            .prepare('SELECT * FROM documents WHERE practice_id = ? AND client_id = ? ORDER BY issued_at DESC')
            .all(s.practiceId, s.clientId ?? '') as Array<Record<string, unknown>>);
    } else if (patientIdFilter) {
      rows = ctx.db
        .prepare('SELECT * FROM documents WHERE practice_id = ? AND patient_id = ? ORDER BY issued_at DESC')
        .all(s.practiceId, patientIdFilter) as Array<Record<string, unknown>>;
    } else if (clientIdFilter) {
      rows = ctx.db
        .prepare('SELECT * FROM documents WHERE practice_id = ? AND client_id = ? ORDER BY issued_at DESC')
        .all(s.practiceId, clientIdFilter) as Array<Record<string, unknown>>;
    } else {
      rows = ctx.db
        .prepare('SELECT * FROM documents WHERE practice_id = ? ORDER BY issued_at DESC')
        .all(s.practiceId) as Array<Record<string, unknown>>;
    }
    sendJson(ctx.res, 200, { documents: rows.map(mapDocRow) });
  });

  router.add('POST', '/api/v1/m04/documents', async (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s || !checkM04Enabled(s.practiceId, ctx.res)) return;
    const b = (ctx.body ?? {}) as {
      docType?: 'receipt' | 'invoice' | 'credit_note';
      clientId?: string;
      patientId?: string;
      visitId?: string;
      paymentMethod?: 'cash' | 'card' | 'qr' | 'bank_transfer';
      isContactPayment?: boolean;
      eetMode?: 'STANDARD' | 'EET_OFF';
      offline?: boolean;
      items?: LineItemInput[];
    };
    if (!b.clientId || !b.items || b.items.length === 0) {
      return sendJson(ctx.res, 400, { error: 'Klient a alespoň jedna položka jsou povinné.' });
    }

    const practice = ctx.db
      .prepare('SELECT is_vat_payer, iban FROM practices WHERE id = ?')
      .get(s.practiceId) as { is_vat_payer: number; iban: string | null } | undefined;
    if (!practice) return sendJson(ctx.res, 404, { error: 'Praxe neexistuje.' });

    const totals = calculateDocumentTotals(b.items, Boolean(practice.is_vat_payer));
    const docType = b.docType ?? 'receipt';
    const paymentMethod = b.paymentMethod ?? 'qr';
    const isContact = b.isContactPayment ?? paymentMethod !== 'bank_transfer';

    const cntRow = ctx.db
      .prepare('SELECT COUNT(*) AS cnt FROM documents WHERE practice_id = ?')
      .get(s.practiceId) as { cnt: number };
    const now = new Date();
    const nowIso = now.toISOString();
    const year = now.getUTCFullYear();
    const seq = String(cntRow.cnt + 1).padStart(5, '0');
    const prefix = docType === 'invoice' ? 'FAK' : docType === 'credit_note' ? 'DOB' : 'UCT';
    const docNumber = `${prefix}-${year}-${seq}`;
    const variableSymbol = `${year}${seq}`;

    let eetStatus = 'skipped_non_contact';
    let eetReceiptId: string | null = null;
    if (isContact && paymentMethod !== 'bank_transfer') {
      if (b.eetMode === 'EET_OFF') {
        eetStatus = 'exempt';
      } else if (b.offline) {
        eetStatus = 'pending';
      } else {
        eetStatus = 'sent';
        eetReceiptId = `EET2-${year}-${seq}`;
      }
    }

    const spaydQr = buildCzechSpaydQr({
      iban: practice.iban ?? 'CZ6508000000192000145399',
      amountCzk: totals.totalGross,
      variableSymbol,
      message: docNumber,
    });

    const id = `doc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const bankMatchStatus = paymentMethod === 'bank_transfer' ? 'unmatched' : 'not_applicable';
    const dueDate =
      docType === 'invoice'
        ? new Date(now.getTime() + 14 * 86400000).toISOString().slice(0, 10)
        : null;

    ctx.db
      .prepare(
        `INSERT INTO documents
         (id, practice_id, doc_type, doc_number, variable_symbol, client_id, patient_id, visit_id, items_json, total_net, total_vat, total_gross, payment_method, is_contact_payment, eet_status, eet_receipt_id, spayd_qr, due_date, paid_at, bank_match_status, issued_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        s.practiceId,
        docType,
        docNumber,
        variableSymbol,
        b.clientId,
        b.patientId ?? null,
        b.visitId ?? null,
        JSON.stringify(totals.items),
        totals.totalNet,
        totals.totalVat,
        totals.totalGross,
        paymentMethod,
        isContact ? 1 : 0,
        eetStatus,
        eetReceiptId,
        spaydQr,
        dueDate,
        isContact ? nowIso : null,
        bankMatchStatus,
        nowIso
      );

    writeAuditLog(ctx.db, {
      practiceId: s.practiceId,
      actorUserId: s.userId,
      actorName: s.fullName,
      entityType: 'document',
      entityId: id,
      action: 'ISSUE_DOCUMENT',
      summary: `Vystaven doklad ${docNumber} (${totals.totalGross} Kč, EET 2.0: ${eetStatus}).`,
    });

    await bus.emit('invoice.issued', {
      practiceId: s.practiceId,
      documentId: id,
      totalGross: totals.totalGross,
    });

    const created = ctx.db.prepare('SELECT * FROM documents WHERE id = ?').get(id) as Record<string, unknown>;
    sendJson(ctx.res, 201, { document: mapDocRow(created) });
  });

  router.add('POST', '/api/v1/m04/eet-flush', (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s || !checkM04Enabled(s.practiceId, ctx.res)) return;
    const pending = ctx.db
      .prepare(`SELECT id, doc_number FROM documents WHERE practice_id = ? AND eet_status = 'pending'`)
      .all(s.practiceId) as Array<{ id: string; doc_number: string }>;

    const upd = ctx.db.prepare(
      `UPDATE documents SET eet_status = 'sent', eet_receipt_id = ? WHERE id = ?`
    );
    for (const p of pending) {
      upd.run(`EET2-SYNC-${p.doc_number}`, p.id);
    }
    sendJson(ctx.res, 200, { sentCount: pending.length });
  });

  router.add('POST', '/api/v1/m04/bank-match', (ctx) => {
    const s = requireClinicalStaff(ctx);
    if (!s || !checkM04Enabled(s.practiceId, ctx.res)) return;
    const b = (ctx.body ?? {}) as {
      transactions?: Array<{ variableSymbol: string; amountCzk: number; counterpartyName?: string }>;
    };
    let matchedCount = 0;
    const now = new Date().toISOString();

    for (const tx of b.transactions ?? []) {
      const doc = ctx.db
        .prepare(
          `SELECT id, total_gross FROM documents WHERE practice_id = ? AND variable_symbol = ? AND bank_match_status = 'unmatched'`
        )
        .get(s.practiceId, tx.variableSymbol) as { id: string; total_gross: number } | undefined;

      let matchedDocId: string | null = null;
      if (doc && Math.abs(doc.total_gross - tx.amountCzk) < 0.05) {
        matchedDocId = doc.id;
        ctx.db
          .prepare(`UPDATE documents SET bank_match_status = 'matched', paid_at = ? WHERE id = ?`)
          .run(now, doc.id);
        matchedCount++;
      }

      ctx.db
        .prepare(
          `INSERT INTO bank_transactions (id, practice_id, variable_symbol, amount_czk, counterparty_name, booked_at, matched_document_id)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          `btx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          s.practiceId,
          tx.variableSymbol,
          tx.amountCzk,
          tx.counterpartyName ?? null,
          now,
          matchedDocId
        );
    }

    sendJson(ctx.res, 200, { matchedCount });
  });

  router.add('GET', '/api/v1/m04/export', (ctx) => {
    const s = requireStaff(ctx);
    if (!s || !checkM04Enabled(s.practiceId, ctx.res)) return;
    const rawFormat = ctx.query.get('format');
    const format = rawFormat === 'pohoda' ? 'pohoda' : rawFormat === 'isdoc' ? 'isdoc' : 'csv';
    const docs = (
      ctx.db
        .prepare('SELECT * FROM documents WHERE practice_id = ? ORDER BY issued_at ASC')
        .all(s.practiceId) as Array<Record<string, unknown>>
    ).map(mapDocRow);

    if (format === 'isdoc') {
      const targetDocId = ctx.query.get('documentId')?.trim();
      const target = targetDocId
        ? docs.find((d) => d.id === targetDocId)
        : docs[docs.length - 1];
      if (!target) {
        return sendJson(ctx.res, 404, {
          error: targetDocId
            ? 'Vybraný doklad pro export ISDOC nebyl nalezen.'
            : 'V praxi zatím není žádný doklad k exportu ISDOC.',
        });
      }
      const prac = ctx.db
        .prepare('SELECT name, ico, dic, iban, is_vat_payer FROM practices WHERE id = ?')
        .get(s.practiceId) as
        | { name: string; ico: string | null; dic: string | null; iban: string | null; is_vat_payer: number }
        | undefined;
      const cli = ctx.db
        .prepare('SELECT display_name, ico, dic, billing_address_json FROM clients WHERE id = ? AND practice_id = ?')
        .get(target.clientId, s.practiceId) as
        | { display_name: string; ico: string | null; dic: string | null; billing_address_json?: string }
        | undefined;
      let addr: { street?: string; city?: string; zip?: string } = {};
      if (cli?.billing_address_json) {
        try {
          addr = JSON.parse(cli.billing_address_json);
        } catch {
          addr = {};
        }
      }
      return sendJson(ctx.res, 200, {
        filename: `${target.docNumber.replace(/[^a-zA-Z0-9_-]+/g, '-')}.isdoc`,
        content: buildIsdocXml({
          doc: target,
          practice: {
            name: prac?.name ?? 'Vet360',
            ico: prac?.ico ?? undefined,
            dic: prac?.dic ?? undefined,
            iban: prac?.iban ?? undefined,
            isVatPayer: prac ? Boolean(prac.is_vat_payer) : false,
          },
          client: cli
            ? {
                displayName: cli.display_name,
                ico: cli.ico ?? undefined,
                dic: cli.dic ?? undefined,
                street: addr.street,
                city: addr.city,
                zip: addr.zip,
              }
            : undefined,
        }),
      });
    }

    if (format === 'pohoda') {
      const rows = docs
        .map(
          (d) =>
            `  <inv:invoice><inv:invoiceHeader><inv:number><typ:numberRequested>${d.docNumber}</typ:numberRequested></inv:number><inv:symVar>${d.variableSymbol}</inv:symVar><inv:date>${d.issuedAt.slice(0, 10)}</inv:date></inv:invoiceHeader><inv:invoiceSummary><inv:homeCurrency><typ:priceNone>${d.totalNet.toFixed(2)}</typ:priceNone><typ:priceHighVAT>${d.totalVat.toFixed(2)}</typ:priceHighVAT><typ:priceHighSum>${d.totalGross.toFixed(2)}</typ:priceHighSum></inv:homeCurrency></inv:invoice>`
        )
        .join('\n');
      return sendJson(ctx.res, 200, {
        filename: 'vet360-pohoda.xml',
        content: `<?xml version="1.0" encoding="UTF-8"?>\n<dat:dataPack version="2.0" application="Vet360">\n${rows}\n</dat:dataPack>`,
      });
    }

    const csvLines = [
      'CisloDokladu;Typ;VS;Datum;Zaklad;DPH;Celkem;EET2;Banka',
      ...docs.map(
        (d) =>
          `${d.docNumber};${d.docType};${d.variableSymbol};${d.issuedAt.slice(0, 10)};${d.totalNet};${d.totalVat};${d.totalGross};${d.eetStatus};${d.bankMatchStatus}`
      ),
    ];
    sendJson(ctx.res, 200, {
      filename: 'vet360-ucetnictvi.csv',
      content: csvLines.join('\n'),
    });
  });
}
