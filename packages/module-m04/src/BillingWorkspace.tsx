import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, FileCheck2, Mail, Plus, Stethoscope, Trash2 } from 'lucide-react';
import {
  formatCzk,
  type CatalogItem,
  type Client,
  type Patient,
} from '@vet360/shared-domain';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Field,
  formatCatalogItemType,
  formatDateCz,
  formatEetStatus,
  formatPluralCz,
  Input,
  PageHeader,
  QrCodeSvg,
  Select,
  SlideoutDrawer,
  TableToolbar,
  type createApiClient,
} from '@vet360/ui';
import type { BillingDocument, DocumentType, PaymentMethod } from './types.js';

const VET_BILLING_UNITS = [
  { value: 'úkon', label: 'úkon' },
  { value: 'ks', label: 'ks (kus)' },
  { value: 'ml', label: 'ml (mililitr)' },
  { value: 'tbl', label: 'tbl (tableta)' },
  { value: 'bal', label: 'bal (balení)' },
  { value: 'dávka', label: 'dávka' },
  { value: 'km', label: 'km (výjezd)' },
  { value: 'hod', label: 'hod (hodina)' },
  { value: 'g', label: 'g (gram)' },
  { value: 'amp', label: 'amp (ampule)' },
  { value: 'pipeta', label: 'pipeta (spot-on)' },
];

interface ClientVisitSummary {
  id: string;
  visitNumber: string;
  patientId: string;
  clientId: string;
  visitDate: string;
  isSurgery: boolean;
  diagnosisText: string;
  therapySummary: string;
  prescriptions: Array<{
    id: string;
    medicineName: string;
    dosage: string;
    quantity: number | null;
  }>;
}

interface DraftDocItem {
  id: string;
  catalogItemId?: string;
  code: string;
  name: string;
  itemType: CatalogItem['itemType'];
  quantity: string;
  unit: string;
  unitPriceNet: string;
  discountPct: string;
  vatRate: number;
  originTag?: string;
}

function makeEmptyDraftItem(): DraftDocItem {
  return {
    id: `row_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    code: 'VLASTNI',
    name: '',
    itemType: 'PROCEDURE',
    quantity: '1',
    unit: 'úkon',
    unitPriceNet: '',
    discountPct: '0',
    vatRate: 21,
  };
}

export const BillingWorkspace: React.FC<{
  api: ReturnType<typeof createApiClient>;
  clients: Client[];
  patients: Patient[];
  catalog: CatalogItem[];
  onCreateClient?: () => void;
}> = ({ api, clients, patients, catalog, onCreateClient }) => {
  const [docs, setDocs] = useState<BillingDocument[]>([]);
  const [selectedDoc, setSelectedDoc] = useState<BillingDocument | null>(null);
  const [issueOpen, setIssueOpen] = useState(false);
  const [search, setSearch] = useState('');

  const [clientId, setClientId] = useState(clients[0]?.id ?? '');
  const [patientId, setPatientId] = useState('');
  const [selectedVisitId, setSelectedVisitId] = useState('');
  const [clientVisits, setClientVisits] = useState<ClientVisitSummary[]>([]);
  const [loadingVisits, setLoadingVisits] = useState(false);

  const [docType, setDocType] = useState<DocumentType>('receipt');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [draftItems, setDraftItems] = useState<DraftDocItem[]>(() => [makeEmptyDraftItem()]);
  const [globalDiscountMode, setGlobalDiscountMode] = useState<'pct' | 'czk'>('pct');
  const [globalDiscountVal, setGlobalDiscountVal] = useState('0');
  const [discountReason, setDiscountReason] = useState('');
  const [issuing, setIssuing] = useState(false);
  const [issueError, setIssueError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [emailToInput, setEmailToInput] = useState('');
  const [emailSending, setEmailSending] = useState(false);
  const [emailStatus, setEmailStatus] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!selectedDoc) {
      setEmailStatus(null);
      return;
    }
    const cli = clients.find((c) => c.id === selectedDoc.clientId);
    setEmailToInput(cli?.email ?? '');
    setEmailStatus(null);
  }, [selectedDoc, clients]);

  const handleSendDocEmail = async () => {
    if (!selectedDoc) return;
    setEmailSending(true);
    setEmailStatus(null);
    try {
      const res = await api.post<{ ok: boolean; message?: string; error?: string }>(
        `/api/v1/m04/documents/${selectedDoc.id}/send-email`,
        { toEmail: emailToInput.trim() || undefined }
      );
      setEmailStatus({
        ok: true,
        text: res.message ?? `Doklad ${selectedDoc.docNumber} byl odeslán e-mailem.`,
      });
    } catch (err: any) {
      setEmailStatus({
        ok: false,
        text: err?.message ?? 'Odeslání dokladu e-mailem se nezdařilo.',
      });
    } finally {
      setEmailSending(false);
    }
  };

  const loadDocs = useCallback(async () => {
    const res = await api.get<{ documents: BillingDocument[] }>('/api/v1/m04/documents');
    setDocs(res.documents);
  }, [api]);

  useEffect(() => {
    void loadDocs();
  }, [loadDocs]);

  useEffect(() => {
    if (!clientId && clients[0]) setClientId(clients[0].id);
  }, [clientId, clients]);

  const clientPatients = useMemo(
    () => (clientId ? patients.filter((p) => p.clientId === clientId) : []),
    [clientId, patients]
  );

  // Keep selected patient aligned with selected client
  useEffect(() => {
    if (patientId && !clientPatients.some((p) => p.id === patientId)) {
      setPatientId('');
    }
  }, [clientPatients, patientId]);

  // Load clinical visits for the selected client/patient when issuing a document
  useEffect(() => {
    if (!issueOpen || !clientId) {
      setClientVisits([]);
      setSelectedVisitId('');
      return;
    }
    let cancelled = false;
    setLoadingVisits(true);
    const qs = new URLSearchParams({ clientId });
    if (patientId) qs.set('patientId', patientId);
    void api
      .get<{ visits: ClientVisitSummary[] }>(`/api/v1/m01/visits?${qs.toString()}`)
      .then((res) => {
        if (!cancelled) {
          setClientVisits(res.visits ?? []);
        }
      })
      .catch(() => {
        if (!cancelled) setClientVisits([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingVisits(false);
      });
    return () => {
      cancelled = true;
    };
  }, [api, clientId, issueOpen, patientId]);

  const billedVisitIds = useMemo(
    () => new Set(docs.map((d) => d.visitId).filter((x): x is string => Boolean(x))),
    [docs]
  );

  const clientMap = new Map(clients.map((c) => [c.id, c.displayName]));
  const patientMap = new Map(patients.map((p) => [p.id, p]));

  const pullItemsFromVisit = (visit: ClientVisitSummary) => {
    setSelectedVisitId(visit.id);
    if (visit.patientId) setPatientId(visit.patientId);
    const pulled: DraftDocItem[] = [];
    const visitTag = `Z návštěvy ${visit.visitNumber} (${formatDateCz(visit.visitDate)})`;

    // 1. Primary clinical procedure / exam from the visit
    const procName = visit.isSurgery
      ? `Chirurgický zákrok${visit.diagnosisText ? ` – ${visit.diagnosisText}` : ''}`
      : visit.diagnosisText
        ? `Klinické vyšetření – ${visit.diagnosisText}`
        : 'Klinické vyšetření';
    const matchedProc = catalog.find(
      (c) => c.itemType === 'PROCEDURE' && c.name.toLowerCase().includes(visit.isSurgery ? 'chirurg' : 'vyšetř')
    );
    pulled.push({
      id: `visit_proc_${visit.id}`,
      catalogItemId: matchedProc?.id,
      code: matchedProc?.code ?? 'VYK-NAV',
      name: matchedProc ? `${matchedProc.name}${visit.diagnosisText ? ` (${visit.diagnosisText})` : ''}` : procName,
      itemType: 'PROCEDURE',
      quantity: '1',
      unit: matchedProc?.unit ?? 'úkon',
      unitPriceNet: matchedProc ? String(matchedProc.unitPriceNet) : '',
      discountPct: '0',
      vatRate: matchedProc?.vatRate ?? 21,
      originTag: visitTag,
    });

    // 2. Prescribed / administered medications from the visit
    for (const rx of visit.prescriptions ?? []) {
      const rxNorm = rx.medicineName.trim().toLowerCase();
      const matchedMed = catalog.find(
        (c) =>
          c.itemType === 'MEDICATION' &&
          (c.name.toLowerCase() === rxNorm ||
            (rxNorm.length >= 4 && c.name.toLowerCase().includes(rxNorm.split(/\s+/)[0])))
      );
      const unitGuess = /ml\b/i.test(rx.dosage)
        ? 'ml'
        : /tbl|tabl/i.test(rx.dosage)
          ? 'tbl'
          : /pipet/i.test(rx.dosage)
            ? 'pipeta'
            : matchedMed?.unit ?? 'ks';
      pulled.push({
        id: `visit_rx_${rx.id}`,
        catalogItemId: matchedMed?.id,
        code: matchedMed?.code ?? 'MED-NAV',
        name: rx.dosage ? `${rx.medicineName} (${rx.dosage})` : rx.medicineName,
        itemType: 'MEDICATION',
        quantity: String(rx.quantity && rx.quantity > 0 ? rx.quantity : 1),
        unit: unitGuess,
        unitPriceNet: matchedMed ? String(matchedMed.unitPriceNet) : '',
        discountPct: '0',
        vatRate: matchedMed?.vatRate ?? 12,
        originTag: 'Podáno / předepsáno v návštěvě',
      });
    }

    setDraftItems((prev) => {
      const nonEmptyExisting = prev.filter((r) => r.name.trim().length > 0);
      return nonEmptyExisting.length === 0 ? pulled : [...nonEmptyExisting, ...pulled];
    });
  };

  const previewTotals = useMemo(() => {
    const raw = draftItems.reduce(
      (acc, row) => {
        const q = Math.max(0, Number(row.quantity) || 0);
        const price = Math.max(0, Number(row.unitPriceNet) || 0);
        const disc = Math.max(0, Math.min(100, Number(row.discountPct) || 0));
        const net = q * price * (1 - disc / 100);
        const vr = Number(row.vatRate) || 0;
        const vat = net * (vr / 100);
        acc.net += net;
        acc.vat += vat;
        acc.byVat[vr] = (acc.byVat[vr] ?? 0) + vat;
        return acc;
      },
      { net: 0, vat: 0, byVat: {} as Record<number, number> }
    );

    const gVal = Math.max(0, Number(globalDiscountVal) || 0);
    const grossBeforeGlobal = raw.net + raw.vat;
    let globalDiscountAmount = 0;
    if (gVal > 0 && grossBeforeGlobal > 0) {
      globalDiscountAmount =
        globalDiscountMode === 'pct'
          ? grossBeforeGlobal * (Math.min(100, gVal) / 100)
          : Math.min(grossBeforeGlobal, gVal);
    }
    const factor = grossBeforeGlobal > 0 ? Math.max(0, (grossBeforeGlobal - globalDiscountAmount) / grossBeforeGlobal) : 1;
    const finalNet = raw.net * factor;
    const finalVat = raw.vat * factor;
    return {
      net: finalNet,
      vat: finalVat,
      gross: finalNet + finalVat,
      globalDiscountAmount,
      byVat: Object.fromEntries(
        Object.entries(raw.byVat).map(([k, v]) => [Number(k), v * factor])
      ) as Record<number, number>,
    };
  }, [draftItems, globalDiscountMode, globalDiscountVal]);

  const updateDraftItem = (id: string, patch: Partial<DraftDocItem>) => {
    setDraftItems((prev) => prev.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  };

  const applyCatalogToRow = (rowId: string, catId: string) => {
    const cat = catalog.find((c) => c.id === catId);
    if (!cat) {
      updateDraftItem(rowId, { catalogItemId: undefined });
      return;
    }
    updateDraftItem(rowId, {
      catalogItemId: cat.id,
      code: cat.code,
      name: cat.name,
      itemType: cat.itemType,
      unit: cat.unit,
      unitPriceNet: String(cat.unitPriceNet),
      vatRate: cat.vatRate,
    });
  };

  const handleIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    setIssueError(null);
    if (!clientId) {
      setIssueError('Vyberte klienta (nebo nejdříve přidejte nového klienta).');
      return;
    }
    const gVal = Math.max(0, Number(globalDiscountVal) || 0);
    const grossBeforeGlobal = draftItems.reduce((sum, r) => {
      if (!r.name.trim()) return sum;
      const q = Math.max(0.01, Number(r.quantity) || 1);
      const p = Math.max(0, Number(r.unitPriceNet) || 0);
      const d = Math.max(0, Math.min(100, Number(r.discountPct) || 0));
      const net = q * p * (1 - d / 100);
      return sum + net * (1 + (Number(r.vatRate) || 0) / 100);
    }, 0);
    const globalFactor =
      gVal > 0 && grossBeforeGlobal > 0
        ? globalDiscountMode === 'pct'
          ? Math.max(0, 1 - Math.min(100, gVal) / 100)
          : Math.max(0, (grossBeforeGlobal - Math.min(grossBeforeGlobal, gVal)) / grossBeforeGlobal)
        : 1;

    const validItems = draftItems
      .map((r) => {
        const lineDisc = Math.max(0, Math.min(100, Number(r.discountPct) || 0));
        const effectiveUnitNet =
          Math.round(Math.max(0, Number(r.unitPriceNet) || 0) * (1 - lineDisc / 100) * globalFactor * 100) /
          100;
        const discLabel =
          lineDisc > 0
            ? ` (sleva ${lineDisc} %)`
            : gVal > 0 && discountReason
              ? ` (${discountReason})`
              : '';
        return {
          catalogItemId: r.catalogItemId,
          code: r.code.trim() || 'POL',
          name: `${r.name.trim()}${discLabel}`,
          itemType: r.itemType,
          quantity: Math.max(0.01, Number(r.quantity) || 1),
          unit: r.unit.trim() || 'ks',
          unitPriceNet: effectiveUnitNet,
          vatRate: Number(r.vatRate) || 0,
        };
      })
      .filter((r) => r.name.length > 0);

    if (validItems.length === 0) {
      setIssueError('Zadejte alespoň jednu položku dokladu (název a cenu).');
      return;
    }

    setIssuing(true);
    try {
      const isContactPayment = paymentMethod !== 'bank_transfer';
      const res = await api.post<{ document: BillingDocument }>('/api/v1/m04/documents', {
        docType,
        clientId,
        patientId: patientId || undefined,
        visitId: selectedVisitId || undefined,
        paymentMethod,
        isContactPayment,
        items: validItems,
      });
      setNotice(`Vystaven doklad ${res.document.docNumber} (${formatCzk(res.document.totalGross)}).`);
      setIssueOpen(false);
      setDraftItems([makeEmptyDraftItem()]);
      setSelectedVisitId('');
      setGlobalDiscountVal('0');
      setDiscountReason('');
      setSelectedDoc(res.document);
      await loadDocs();
    } catch (err: any) {
      setIssueError(err?.message ?? 'Vystavení dokladu se nezdařilo.');
    } finally {
      setIssuing(false);
    }
  };

  const handleDownloadExport = async (format: 'csv' | 'pohoda' | 'isdoc', documentId?: string) => {
    try {
      const qs = documentId ? `&documentId=${encodeURIComponent(documentId)}` : '';
      const res = await api.get<{ content: string; filename: string }>(
        `/api/v1/m04/export?format=${format}${qs}`
      );
      const blob = new Blob([res.content], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = res.filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      setNotice(err?.message ?? 'Export dokladů se nezdařil.');
    }
  };

  const filteredDocs = docs.filter((d) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    const client = (clientMap.get(d.clientId) ?? '').toLowerCase();
    return (
      d.docNumber.toLowerCase().includes(q) ||
      d.variableSymbol.toLowerCase().includes(q) ||
      client.includes(q)
    );
  });

  return (
    <div>
      <PageHeader
        title="Doklady & EET 2.0"
        count={docs.length}
        subtitle="Účtenky, faktury se SPAYD QR platbou, EET 2.0 evidence a export pro účetní."
        actions={
          <>
            <Button variant="secondary" onClick={() => handleDownloadExport('csv')}>
              <Download size={15} /> CSV
            </Button>
            <Button variant="secondary" onClick={() => handleDownloadExport('pohoda')}>
              <Download size={15} /> Pohoda XML
            </Button>
            <Button variant="secondary" onClick={() => handleDownloadExport('isdoc')}>
              <Download size={15} /> ISDOC 6.0.2
            </Button>
            <Button onClick={() => setIssueOpen(true)}>
              <Plus size={16} /> Vystavit doklad
            </Button>
          </>
        }
      />

      {notice && (
        <div style={{ marginBottom: 18 }}>
          <Card tone="mint">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontWeight: 600, color: 'var(--vet-success)' }}>{notice}</span>
              <Button variant="tertiary" size="sm" onClick={() => setNotice(null)}>
                Skrýt
              </Button>
            </div>
          </Card>
        </div>
      )}

      <TableToolbar
        countText={`Zobrazeno: ${formatPluralCz(filteredDocs.length, 'doklad', 'doklady', 'dokladů')} · kliknutím zobrazíte SPAYD QR platbu`}
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Hledat číslo dokladu, VS nebo klienta…"
      />

      <DataTable
        rows={filteredDocs}
        rowKey={(d) => d.id}
        onRowClick={(d) => setSelectedDoc(d)}
        columns={[
          {
            key: 'num',
            header: 'Číslo dokladu',
            numeric: true,
            render: (d) => <strong>{d.docNumber}</strong>,
          },
          {
            key: 'client',
            header: 'Klient',
            render: (d) => clientMap.get(d.clientId) ?? d.clientId,
          },
          { key: 'vs', header: 'Var. symbol', numeric: true, render: (d) => d.variableSymbol },
          {
            key: 'total',
            header: 'Celkem s DPH',
            numeric: true,
            render: (d) => <strong>{formatCzk(d.totalGross)}</strong>,
          },
          {
            key: 'eet',
            header: 'EET 2.0',
            render: (d) => (
              <Badge
                tone={
                  d.eetStatus === 'sent'
                    ? 'success'
                    : d.eetStatus === 'pending'
                      ? 'warning'
                      : 'neutral'
                }
              >
                {formatEetStatus(d.eetStatus)}
              </Badge>
            ),
          },
          {
            key: 'bank',
            header: 'Úhrada / Banka',
            render: (d) => (
              <Badge tone={d.bankMatchStatus === 'unmatched' ? 'warning' : 'success'}>
                {d.bankMatchStatus === 'unmatched'
                  ? 'Čeká na úhradu'
                  : d.bankMatchStatus === 'matched'
                    ? 'Spárováno z banky'
                    : 'Uhrazeno na místě'}
              </Badge>
            ),
          },
        ]}
      />

      <SlideoutDrawer
        open={issueOpen}
        eyebrow="Pokladna a fakturace"
        title="Vystavit doklad"
        width={640}
        onClose={() => setIssueOpen(false)}
        footer={
          <>
            <Button type="button" variant="tertiary" onClick={() => setIssueOpen(false)}>
              Zrušit
            </Button>
            <Button type="submit" form="m04-issue-form" disabled={issuing}>
              {issuing ? 'Vystavuji…' : `Vystavit (${formatCzk(previewTotals.gross)})`}
            </Button>
          </>
        }
      >
        <form
          id="m04-issue-form"
          onSubmit={handleIssue}
          style={{ display: 'flex', flexDirection: 'column', gap: 18 }}
        >
          {issueError && (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 10,
                background: 'var(--vet-danger-soft)',
                border: '1px solid #f5c2cb',
                color: 'var(--vet-danger)',
                fontSize: 14,
              }}
            >
              {issueError}
            </div>
          )}

          <div className="vet-form-row">
            <Field label="Typ dokladu">
              <Select value={docType} onChange={(e) => setDocType(e.target.value as DocumentType)}>
                <option value="receipt">Pokladní účtenka</option>
                <option value="invoice">Faktura</option>
              </Select>
            </Field>
            <Field label="Způsob úhrady">
              <Select
                allowCreate
                listKey="m04-payment-methods"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
              >
                <option value="cash">Hotovost (EET 2.0)</option>
                <option value="qr">QR platba u lékařky (EET 2.0)</option>
                <option value="card">Terminál / karta (EET 2.0)</option>
                <option value="bank_transfer">Bankovní převod (mimo EET)</option>
              </Select>
            </Field>
          </div>

          <div className="vet-form-row">
            <Field label="Klient" required>
              <Select
                searchable
                searchPlaceholder="Hledat klienta…"
                createActionLabel="Přidat klienta"
                onCreateAction={onCreateClient}
                value={clientId}
                onChange={(e) => {
                  setClientId(e.target.value);
                  setSelectedVisitId('');
                }}
              >
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.displayName}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="Pacient (volitelné)">
              <Select
                searchable
                clearable
                searchPlaceholder="Hledat zvíře klienta…"
                value={patientId}
                onChange={(e) => {
                  setPatientId(e.target.value);
                  setSelectedVisitId('');
                }}
                disabled={!clientId || clientPatients.length === 0}
              >
                <option value="">
                  {clientPatients.length === 0 ? 'Klient nemá zvířata' : '— Bez vazby na pacienta —'}
                </option>
                {clientPatients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.speciesName})
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          {/* Clinical-to-Billing Bridge: Pull items from patient's unbilled/recent visit */}
          {clientId && (loadingVisits || clientVisits.length > 0) && (
            <div
              style={{
                padding: '12px 14px',
                borderRadius: 12,
                border: '1px solid var(--vet-iris-border)',
                background: 'var(--vet-iris-tint)',
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontWeight: 600, fontSize: 14, color: 'var(--vet-iris)' }}>
                  <Stethoscope size={15} />
                  <span>Převzít výkony a léky z návštěvy pacienta</span>
                </div>
                {(() => {
                  const unbilled = clientVisits.filter((v) => !billedVisitIds.has(v.id)).length;
                  return unbilled > 0 ? (
                    <Badge tone="warning">Nevyúčtováno: {unbilled}</Badge>
                  ) : null;
                })()}
              </div>
              {loadingVisits ? (
                <div style={{ fontSize: 13, color: 'var(--vet-text-muted)' }}>Načítám návštěvy…</div>
              ) : (
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <div style={{ flex: 1, minWidth: 220 }}>
                    <Select
                      searchable
                      clearable
                      value={selectedVisitId}
                      onChange={(e) => setSelectedVisitId(e.target.value)}
                    >
                      <option value="">Vyberte návštěvu k vyúčtování…</option>
                      {clientVisits.map((v) => {
                        const pat = patientMap.get(v.patientId);
                        const isBilled = billedVisitIds.has(v.id);
                        return (
                          <option key={v.id} value={v.id}>
                            {formatDateCz(v.visitDate)} · {pat?.name ?? 'Pacient'}
                            {v.diagnosisText ? ` – ${v.diagnosisText}` : ''}
                            {v.prescriptions.length > 0 ? ` (${v.prescriptions.length} léků)` : ''}
                            {isBilled ? ' [vyúčtováno]' : ' [nevyúčtováno]'}
                          </option>
                        );
                      })}
                    </Select>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={!selectedVisitId}
                    onClick={() => {
                      const v = clientVisits.find((x) => x.id === selectedVisitId);
                      if (v) pullItemsFromVisit(v);
                    }}
                  >
                    <FileCheck2 size={14} /> Načíst do dokladu
                  </Button>
                </div>
              )}
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: 15 }}>Položky dokladu ({draftItems.length})</strong>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setDraftItems((prev) => [...prev, makeEmptyDraftItem()])}
              >
                <Plus size={14} /> Přidat položku
              </Button>
            </div>

            {draftItems.map((row, idx) => {
              const rowQty = Math.max(0, Number(row.quantity) || 0);
              const rowPrice = Math.max(0, Number(row.unitPriceNet) || 0);
              const rowDisc = Math.max(0, Math.min(100, Number(row.discountPct) || 0));
              const rowGross = rowQty * rowPrice * (1 - rowDisc / 100) * (1 + (Number(row.vatRate) || 0) / 100);
              return (
                <div
                  key={row.id}
                  style={{
                    padding: '14px',
                    borderRadius: 12,
                    border: '1px solid var(--vet-border)',
                    background: '#ffffff',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 12,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--vet-text-muted)' }}>
                        Položka #{idx + 1}
                      </span>
                      {row.originTag && <Badge tone="info">{row.originTag}</Badge>}
                    </div>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                      <span className="tabular-nums" style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--vet-text)' }}>
                        {formatCzk(rowGross)}
                      </span>
                      {draftItems.length > 1 && (
                        <Button
                          type="button"
                          size="sm"
                          variant="tertiary"
                          onClick={() => setDraftItems((prev) => prev.filter((x) => x.id !== row.id))}
                        >
                          <Trash2 size={14} /> Odebrat
                        </Button>
                      )}
                    </div>
                  </div>

                  {catalog.length > 0 && (
                    <Field label="Vybrat z ceníku (volitelné)">
                      <Select
                        searchable
                        clearable
                        searchPlaceholder="Hledat výkon, výjezd nebo lék…"
                        value={row.catalogItemId ?? ''}
                        onChange={(e) => applyCatalogToRow(row.id, e.target.value)}
                      >
                        <option value="">— Zadat položku ručně —</option>
                        {catalog.map((i) => (
                          <option key={i.id} value={i.id}>
                            [{formatCatalogItemType(i.itemType)}] {i.name} ({i.unitPriceNet} Kč / {i.unit})
                          </option>
                        ))}
                      </Select>
                    </Field>
                  )}

                  <Field label="Název položky" required>
                    <Input
                      value={row.name}
                      onChange={(e) => updateDraftItem(row.id, { name: e.target.value })}
                      placeholder="Např. Klinické vyšetření, vakcinace, výjezd…"
                      required
                    />
                  </Field>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.2fr 1fr', gap: 10 }}>
                    <Field label="Množství">
                      <Input
                        type="number"
                        step="any"
                        min="0.01"
                        value={row.quantity}
                        onChange={(e) => updateDraftItem(row.id, { quantity: e.target.value })}
                      />
                    </Field>
                    <Field label="Jednotka">
                      <Select
                        searchable
                        allowCreate
                        listKey="m04-units"
                        searchPlaceholder="Hledat nebo přidat jednotku…"
                        value={row.unit}
                        onChange={(e) => updateDraftItem(row.id, { unit: e.target.value })}
                      >
                        {!VET_BILLING_UNITS.some((u) => u.value === row.unit) && row.unit && (
                          <option value={row.unit}>{row.unit}</option>
                        )}
                        {VET_BILLING_UNITS.map((u) => (
                          <option key={u.value} value={u.value}>
                            {u.label}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Sleva (%)">
                      <Input
                        type="number"
                        step="1"
                        min="0"
                        max="100"
                        value={row.discountPct}
                        onChange={(e) => updateDraftItem(row.id, { discountPct: e.target.value })}
                      />
                    </Field>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <Field label="Cena za j. bez DPH (Kč)" required>
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        value={row.unitPriceNet}
                        onChange={(e) => updateDraftItem(row.id, { unitPriceNet: e.target.value })}
                        placeholder="0"
                        required
                      />
                    </Field>
                    <Field label="Sazba DPH">
                      <Select
                        value={String(row.vatRate)}
                        onChange={(e) => updateDraftItem(row.id, { vatRate: Number(e.target.value) })}
                      >
                        <option value="21">21 % (základní – výkony)</option>
                        <option value="12">12 % (snížená – léčiva)</option>
                        <option value="0">0 % (osvobozeno / neplátce)</option>
                      </Select>
                    </Field>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Global Invoice Discount + Reason */}
          <div className="vet-form-row">
            <Field label="Sleva na celý doklad">
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 84px', gap: 8 }}>
                <Input
                  type="number"
                  min="0"
                  step="any"
                  value={globalDiscountVal}
                  onChange={(e) => setGlobalDiscountVal(e.target.value)}
                  placeholder="0"
                />
                <Select
                  value={globalDiscountMode}
                  onChange={(e) => setGlobalDiscountMode(e.target.value as 'pct' | 'czk')}
                >
                  <option value="pct">%</option>
                  <option value="czk">Kč</option>
                </Select>
              </div>
            </Field>
            <Field label="Důvod slevy (volitelné)">
              <Select
                clearable
                allowCreate
                listKey="m04-discount-reasons"
                value={discountReason}
                onChange={(e) => setDiscountReason(e.target.value)}
              >
                <option value="">— Bez důvodu —</option>
                <option value="Stálý klient">Stálý klient</option>
                <option value="Chovatelská / útulková sleva">Chovatelská / útulková sleva</option>
                <option value="Množstevní sleva">Množstevní sleva</option>
                <option value="Korekce">Korekce</option>
              </Select>
            </Field>
          </div>

          <Card tone="mint">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--vet-text-muted)' }}>Základ bez DPH</span>
                <span className="tabular-nums">{formatCzk(previewTotals.net)}</span>
              </div>
              {previewTotals.globalDiscountAmount > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--vet-iris)' }}>
                  <span>Sleva na doklad{discountReason ? ` (${discountReason})` : ''}</span>
                  <span className="tabular-nums">−{formatCzk(previewTotals.globalDiscountAmount)}</span>
                </div>
              )}
              {Object.entries(previewTotals.byVat)
                .filter(([, amt]) => amt > 0.005)
                .map(([rate, amt]) => (
                  <div key={rate} style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: 'var(--vet-text-muted)' }}>DPH {rate} %</span>
                    <span className="tabular-nums">{formatCzk(amt)}</span>
                  </div>
                ))}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  paddingTop: 8,
                  borderTop: '1px solid var(--vet-sidebar-border)',
                  fontSize: 16,
                  fontWeight: 700,
                }}
              >
                <span>Celkem k úhradě</span>
                <span className="tabular-nums">{formatCzk(previewTotals.gross)}</span>
              </div>
            </div>
          </Card>
        </form>
      </SlideoutDrawer>

      <SlideoutDrawer
        open={Boolean(selectedDoc)}
        eyebrow="Doklad"
        title={selectedDoc ? selectedDoc.docNumber : ''}
        subtitle={
          selectedDoc ? clientMap.get(selectedDoc.clientId) ?? selectedDoc.clientId : ''
        }
        width={540}
        onClose={() => setSelectedDoc(null)}
        footer={
          selectedDoc ? (
            <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', gap: 8 }}>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void handleDownloadExport('isdoc', selectedDoc.id)}
              >
                <Download size={14} /> Stáhnout ISDOC 6.0.2
              </Button>
              <Button variant="tertiary" onClick={() => setSelectedDoc(null)}>
                Zavřít
              </Button>
            </div>
          ) : null
        }
      >
        {selectedDoc && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <Card tone="mint">
              <div style={{ display: 'flex', gap: 18, alignItems: 'center', flexWrap: 'wrap' }}>
                <QrCodeSvg value={selectedDoc.spaydQr} size={132} />
                <div>
                  <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--vet-brand-green-dark)' }}>
                    QR PLATBA (SPAYD) · VS {selectedDoc.variableSymbol}
                  </div>
                  <div className="tabular-nums vet-heading" style={{ fontSize: 24, fontWeight: 700, marginTop: 4 }}>
                    {formatCzk(selectedDoc.totalGross)}
                  </div>
                  <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)', marginTop: 6 }}>
                    EET 2.0: {selectedDoc.eetReceiptId ?? formatEetStatus(selectedDoc.eetStatus)}
                  </div>
                </div>
              </div>
            </Card>
            <Card>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ fontWeight: 600, fontSize: 14 }}>Odeslat doklad klientovi e-mailem</div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <div style={{ flex: 1, minWidth: 200 }}>
                    <Input
                      type="email"
                      value={emailToInput}
                      onChange={(e) => setEmailToInput(e.target.value)}
                      placeholder="e-mail@klienta.cz"
                    />
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={emailSending || !emailToInput.trim()}
                    onClick={() => void handleSendDocEmail()}
                  >
                    <Mail size={15} /> {emailSending ? 'Odesílám…' : 'Odeslat e-mailem'}
                  </Button>
                </div>
                {emailStatus && (
                  <div
                    className={`vet-badge ${emailStatus.ok ? 'vet-badge-success' : 'vet-badge-danger'}`}
                    style={{ borderRadius: 10, padding: '8px 12px', whiteSpace: 'normal', lineHeight: 1.4 }}
                  >
                    {emailStatus.text}
                  </div>
                )}
              </div>
            </Card>
            <DataTable
              rows={selectedDoc.items}
              rowKey={(i) => `${i.code}-${i.name}-${i.quantity}`}
              columns={[
                { key: 'name', header: 'Položka', render: (i) => i.name },
                {
                  key: 'type',
                  header: 'Skupina',
                  render: (i) => <Badge>{formatCatalogItemType(i.itemType)}</Badge>,
                },
                { key: 'qty', header: 'Množství', numeric: true, render: (i) => `${i.quantity} ${i.unit}` },
                {
                  key: 'price',
                  header: 'Bez DPH',
                  numeric: true,
                  render: (i) => formatCzk(i.unitPriceNet * i.quantity),
                },
              ]}
            />
          </div>
        )}
      </SlideoutDrawer>
    </div>
  );
};
