import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Mail,
  Minus,
  Plus,
  QrCode,
  Receipt,
  Sparkles,
  Stethoscope,
  Trash2,
} from 'lucide-react';
import {
  calculateDocumentTotals,
  formatCzk,
  type CalendarEvent,
  type CatalogItem,
  type Client,
  type LineItemInput,
  type Patient,
  type Practice,
} from '@vet360/shared-domain';
import {
  Badge,
  Button,
  Field,
  Input,
  QrCodeSvg,
  Select,
  SlideoutDrawer,
} from '@vet360/ui';
import { formatCzDate, getBatchStatus, todayIso } from './helpers.js';
import type {
  BillingSubTab,
  MobileBatch,
  MobileDocument,
  MobileOverdueReview,
  QuickBillPrefill,
} from './types.js';

const PAYMENT_LABELS: Record<'qr' | 'cash' | 'card' | 'bank_transfer', string> = {
  qr: 'QR platba',
  cash: 'Hotově',
  card: 'Kartou',
  bank_transfer: 'Převodem',
};

export const BillingAlertsTab: React.FC<{
  subTab: BillingSubTab;
  onSubTabChange: (tab: BillingSubTab) => void;
  practice: Practice | null;
  clients: Client[];
  patients: Patient[];
  catalog: CatalogItem[];
  documents: MobileDocument[];
  batches: MobileBatch[];
  overdueReviews: MobileOverdueReview[];
  calendarAlerts: CalendarEvent[];
  prefill: QuickBillPrefill | null;
  onConsumePrefill: () => void;
  onCreateDocument: (payload: {
    docType: 'receipt' | 'invoice';
    clientId: string;
    patientId?: string;
    visitId?: string;
    paymentMethod: 'cash' | 'card' | 'qr' | 'bank_transfer';
    items: LineItemInput[];
  }) => Promise<MobileDocument>;
  onStartVisit: (patientId: string, clientId?: string) => void;
  onJumpToStock: () => void;
  onOpenAi: () => void;
  onSendDocumentEmail?: (docId: string, toEmail?: string) => Promise<{ ok: boolean; message?: string }>;
}> = ({
  subTab,
  onSubTabChange,
  practice,
  clients,
  patients,
  catalog,
  documents,
  batches,
  overdueReviews,
  calendarAlerts,
  prefill,
  onConsumePrefill,
  onCreateDocument,
  onStartVisit,
  onJumpToStock,
  onOpenAi,
  onSendDocumentEmail,
}) => {
  const [clientId, setClientId] = useState(clients[0]?.id ?? '');
  const [patientId, setPatientId] = useState('');
  const [visitId, setVisitId] = useState<string | undefined>(undefined);
  const [docType, setDocType] = useState<'receipt' | 'invoice'>('receipt');
  const [paymentMethod, setPaymentMethod] = useState<'qr' | 'cash' | 'card' | 'bank_transfer'>('qr');
  const [items, setItems] = useState<LineItemInput[]>([]);
  const [addCatalogId, setAddCatalogId] = useState('');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeQrDoc, setActiveQrDoc] = useState<MobileDocument | null>(null);

  const clientMap = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients]);
  const patientMap = useMemo(() => new Map(patients.map((p) => [p.id, p])), [patients]);
  const catalogMap = useMemo(() => new Map(catalog.map((c) => [c.id, c])), [catalog]);

  useEffect(() => {
    if (!clientId && clients[0]) setClientId(clients[0].id);
  }, [clientId, clients]);

  useEffect(() => {
    if (!prefill) return;
    setClientId(prefill.clientId || clients[0]?.id || '');
    setPatientId(prefill.patientId ?? '');
    setVisitId(prefill.visitId);
    if (prefill.items && prefill.items.length > 0) {
      setItems(prefill.items);
    }
    onConsumePrefill();
  }, [clients, onConsumePrefill, prefill]);

  const clientPatients = useMemo(
    () => patients.filter((p) => !clientId || p.clientId === clientId),
    [clientId, patients]
  );

  const totals = useMemo(
    () => calculateDocumentTotals(items, practice?.isVatPayer ?? true),
    [items, practice?.isVatPayer]
  );

  const today = todayIso();
  const expiredOrExpiring = useMemo(
    () =>
      batches.filter((b) => {
        if (b.stockQty <= 0) return false;
        const st = getBatchStatus(b, today);
        return st.isExpired || st.isExpiringSoon || st.isOpenedExpired;
      }),
    [batches, today]
  );

  const openedBatches = useMemo(
    () => batches.filter((b) => Boolean(b.openedAt) && b.stockQty > 0),
    [batches]
  );

  const uniqueBatchAlertsCount = useMemo(() => {
    const ids = new Set<string>();
    for (const b of expiredOrExpiring) ids.add(b.id);
    for (const b of openedBatches) ids.add(b.id);
    return ids.size;
  }, [expiredOrExpiring, openedBatches]);

  const totalAlerts =
    uniqueBatchAlertsCount + overdueReviews.length + calendarAlerts.length;

  const [emailToInput, setEmailToInput] = useState('');
  const [emailSending, setEmailSending] = useState(false);
  const [emailFeedback, setEmailFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const handleAddCatalogItem = (catId: string) => {
    const c = catalogMap.get(catId);
    if (!c) return;
    setItems((prev) => {
      const idx = prev.findIndex((row) => row.catalogItemId === c.id);
      if (idx >= 0) {
        return prev.map((row, i) =>
          i === idx ? { ...row, quantity: Number((row.quantity + 1).toFixed(2)) } : row
        );
      }
      return [
        ...prev,
        {
          catalogItemId: c.id,
          code: c.code,
          name: c.name,
          itemType: c.itemType,
          quantity: 1,
          unit: c.unit,
          unitPriceNet: c.effectiveSalePriceNet ?? c.unitPriceNet,
          vatRate: c.vatRate,
        },
      ];
    });
    setAddCatalogId('');
  };

  const adjustItemQty = (index: number, delta: number) => {
    setItems((prev) =>
      prev
        .map((row, i) =>
          i === index ? { ...row, quantity: Number((row.quantity + delta).toFixed(2)) } : row
        )
        .filter((row) => row.quantity > 0)
    );
  };

  const handleCreateDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clientId || items.length === 0) {
      setError('Vyberte klienta a přidejte alespoň jednu položku z ceníku.');
      return;
    }
    setError(null);
    setCreating(true);
    try {
      const created = await onCreateDocument({
        docType,
        clientId,
        patientId: patientId || undefined,
        visitId,
        paymentMethod,
        items,
      });
      setItems([]);
      setVisitId(undefined);
      setActiveQrDoc(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Vystavení dokladu se nezdařilo.');
    } finally {
      setCreating(false);
    }
  };

  const activeQrClient = activeQrDoc ? clientMap.get(activeQrDoc.clientId) : undefined;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Native Large Title */}
      <div className="vet-app-screen-header">
        <h1 className="vet-app-large-title">Pokladna</h1>
        <button
          type="button"
          className="vet-app-icon-btn"
          aria-label="AI Terénní kopilot"
          title="AI Terénní kopilot"
          onClick={onOpenAi}
        >
          <Sparkles size={17} strokeWidth={2} color="#6358de" />
        </button>
      </div>

      {/* iOS Segmented Switcher */}
      <div className="vet-app-segmented" role="tablist" aria-label="Sekce pokladny">
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'checkout'}
          className={`vet-app-segmented-btn ${subTab === 'checkout' ? 'vet-app-segmented-btn-active' : ''}`}
          onClick={() => onSubTabChange('checkout')}
        >
          Pokladna & QR ({documents.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'alerts'}
          className={`vet-app-segmented-btn ${subTab === 'alerts' ? 'vet-app-segmented-btn-active' : ''}`}
          onClick={() => onSubTabChange('alerts')}
        >
          Hlídání ({totalAlerts})
        </button>
      </div>

      {subTab === 'checkout' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* Quick Mobile Checkout Surface */}
          <form onSubmit={handleCreateDoc} className="vet-app-surface" style={{ gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Receipt size={18} color="#0b996f" />
              <strong style={{ fontSize: 16.5 }}>Rychlý doklad v terénu</strong>
            </div>

            <Field label="Klient" required>
              <Select
                aria-label="Vybrat klienta"
                value={clientId}
                onChange={(e) => {
                  setClientId(e.target.value);
                  setPatientId('');
                }}
                searchable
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
                aria-label="Vybrat pacienta"
                value={patientId}
                onChange={(e) => setPatientId(e.target.value)}
                clearable
                searchable
              >
                <option value="">Bez vazby na konkrétní zvíře</option>
                {clientPatients.map((p) => (
                  <option key={p.id} value={p.id} data-right={p.uid}>
                    {p.name} ({p.speciesName})
                  </option>
                ))}
              </Select>
            </Field>

            <div className="vet-app-segmented">
              <button
                type="button"
                className={`vet-app-segmented-btn ${docType === 'receipt' ? 'vet-app-segmented-btn-active' : ''}`}
                onClick={() => setDocType('receipt')}
              >
                Účtenka
              </button>
              <button
                type="button"
                className={`vet-app-segmented-btn ${docType === 'invoice' ? 'vet-app-segmented-btn-active' : ''}`}
                onClick={() => setDocType('invoice')}
              >
                Faktura
              </button>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                gap: 8,
              }}
            >
              {(['qr', 'cash', 'card', 'bank_transfer'] as const).map((pm) => (
                <button
                  key={pm}
                  type="button"
                  className={`vet-mobile-chip ${paymentMethod === pm ? 'vet-mobile-chip-active' : ''}`}
                  style={{
                    justifyContent: 'center',
                    width: '100%',
                    ...(paymentMethod === pm ? {} : { background: '#f4f5f7', boxShadow: 'none' }),
                  }}
                  onClick={() => setPaymentMethod(pm)}
                >
                  {PAYMENT_LABELS[pm]}
                </button>
              ))}
            </div>

            <Field label="Přidat položku z ceníku">
              <Select
                aria-label="Přidat položku z ceníku"
                value={addCatalogId}
                onChange={(e) => {
                  if (e.target.value) handleAddCatalogItem(e.target.value);
                }}
                searchable
              >
                <option value="">+ Vyberte výkon, léčivo nebo materiál…</option>
                {catalog
                  .filter((c) => c.isActive)
                  .map((c) => (
                    <option
                      key={c.id}
                      value={c.id}
                      data-right={`${formatCzk(c.effectiveSalePriceNet ?? c.unitPriceNet)} / ${c.unit}`}
                    >
                      {c.name}
                    </option>
                  ))}
              </Select>
            </Field>

            {items.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {items.map((item, idx) => (
                  <div
                    key={`${item.code}-${idx}`}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      padding: '10px 12px',
                      background: '#f4f5f7',
                      borderRadius: 14,
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 14, fontWeight: 600 }}>{item.name}</div>
                      <div className="tabular-nums" style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>
                        {formatCzk(item.unitPriceNet)} / {item.unit} (+{item.vatRate}% DPH)
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      <button
                        type="button"
                        onClick={() => adjustItemQty(idx, -1)}
                        aria-label="Snížit množství"
                        style={{
                          width: 40,
                          height: 40,
                          borderRadius: 10,
                          border: 'none',
                          background: '#ffffff',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                        }}
                      >
                        <Minus size={15} />
                      </button>
                      <strong className="tabular-nums" style={{ minWidth: 26, textAlign: 'center', fontSize: 14 }}>
                        {item.quantity}
                      </strong>
                      <button
                        type="button"
                        onClick={() => adjustItemQty(idx, 1)}
                        aria-label="Zvýšit množství"
                        style={{
                          width: 40,
                          height: 40,
                          borderRadius: 10,
                          border: 'none',
                          background: '#ffffff',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                        }}
                      >
                        <Plus size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                        aria-label="Odstranit položku"
                        style={{
                          width: 40,
                          height: 40,
                          borderRadius: 10,
                          border: 'none',
                          background: 'transparent',
                          color: '#b51d37',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                        }}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                ))}

                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'baseline',
                    paddingTop: 8,
                    borderTop: '1px solid #f0f0f0',
                  }}
                >
                  <span style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>Celkem k úhradě</span>
                  <strong className="tabular-nums" style={{ fontSize: 22, color: 'var(--vet-text)' }}>
                    {formatCzk(totals.totalGross)}
                  </strong>
                </div>
              </div>
            )}

            {error && (
              <div className="vet-badge vet-badge-danger" style={{ borderRadius: 12, padding: '8px 12px', whiteSpace: 'normal' }}>
                {error}
              </div>
            )}

            <Button type="submit" disabled={creating || items.length === 0} style={{ minHeight: 48, borderRadius: 16 }}>
              <QrCode size={16} />
              {creating ? 'Vystavuji doklad…' : 'Vystavit doklad a zobrazit QR'}
            </Button>
          </form>

          {/* Grouped Inset List of Recent Documents */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <strong style={{ fontSize: 15, paddingLeft: 4 }}>Poslední doklady ({documents.length})</strong>
            <div className="vet-app-list-group">
              {documents.map((doc) => {
                const owner = clientMap.get(doc.clientId);
                const isPaid = Boolean(doc.paidAt) || doc.bankMatchStatus === 'matched';
                return (
                  <div
                    key={doc.id}
                    className="vet-app-list-row"
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      setActiveQrDoc(doc);
                      setEmailToInput(owner?.email ?? '');
                      setEmailFeedback(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setActiveQrDoc(doc);
                        setEmailToInput(owner?.email ?? '');
                        setEmailFeedback(null);
                      }
                    }}
                    style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10, cursor: 'pointer' }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                      <div>
                        <strong className="tabular-nums" style={{ fontSize: 15.5 }}>
                          {doc.docNumber}
                        </strong>
                        <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>
                          {owner?.displayName ?? 'Klient'} · {formatCzDate(doc.issuedAt)}
                        </div>
                      </div>
                      <strong className="tabular-nums" style={{ fontSize: 17 }}>
                        {formatCzk(doc.totalGross)}
                      </strong>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <Badge tone={isPaid ? 'success' : 'warning'}>
                          {isPaid ? 'Uhrazeno' : 'Čeká na úhradu'}
                        </Badge>
                        <Badge tone="neutral">{PAYMENT_LABELS[doc.paymentMethod] ?? doc.paymentMethod}</Badge>
                      </div>

                      <button
                        type="button"
                        className="vet-mobile-chip"
                        style={{
                          background: 'var(--vet-iris-soft)',
                          color: 'var(--vet-iris)',
                          fontWeight: 600,
                          boxShadow: 'none',
                        }}
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveQrDoc(doc);
                          setEmailToInput(owner?.email ?? '');
                          setEmailFeedback(null);
                        }}
                      >
                        <QrCode size={14} />
                        Detail & QR
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        /* Alerts / Hlídání Sub-Tab */
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {totalAlerts === 0 && openedBatches.length === 0 ? (
            <div className="vet-app-surface" style={{ alignItems: 'center', textAlign: 'center', padding: 24 }}>
              <CheckCircle2 size={26} color="#0b996f" />
              <strong>Všechny lhůty i šarže jsou v pořádku</strong>
            </div>
          ) : null}

          {openedBatches.length > 0 && (
            <div className="vet-app-surface">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: 15.5 }}>Otevřená balení ({openedBatches.length})</strong>
                <button
                  type="button"
                  className="vet-mobile-chip"
                  style={{ background: '#f4f5f7', boxShadow: 'none' }}
                  onClick={onJumpToStock}
                >
                  Otevřít Auto
                </button>
              </div>
              {openedBatches.map((b) => {
                const st = getBatchStatus(b, today);
                return (
                  <div
                    key={b.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 8,
                      paddingTop: 8,
                      borderTop: '1px solid #f0f0f0',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 14, fontWeight: 600 }}>{b.medicationName}</div>
                      <div style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>
                        Šarže {b.batchNumber} · {b.stockQty} {b.unit}
                      </div>
                    </div>
                    <span
                      className={`vet-stock-opened-badge ${
                        st.isOpenedExpired ? 'vet-stock-opened-badge-expired' : ''
                      }`}
                    >
                      <span className="vet-stock-opened-dot" aria-hidden="true" />
                      {st.openedDaysLeft !== null
                        ? st.openedDaysLeft < 0
                          ? 'Po lhůtě!'
                          : `Zbývá ${st.openedDaysLeft} d`
                        : 'Otevřeno'}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          {expiredOrExpiring.length > 0 && (
            <div className="vet-app-surface">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: 15.5, color: '#9f1239' }}>
                  Expirace šarží ({expiredOrExpiring.length})
                </strong>
                <button
                  type="button"
                  className="vet-mobile-chip"
                  style={{ background: '#f4f5f7', boxShadow: 'none' }}
                  onClick={onJumpToStock}
                >
                  Řešit ve skladu
                </button>
              </div>
              {expiredOrExpiring.map((b) => {
                const st = getBatchStatus(b, today);
                return (
                  <div
                    key={b.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 8,
                      paddingTop: 8,
                      borderTop: '1px solid #f0f0f0',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 14, fontWeight: 600 }}>{b.medicationName}</div>
                      <div style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>
                        Šarže {b.batchNumber} · {b.stockQty} {b.unit}
                      </div>
                    </div>
                    <Badge tone={st.isExpired ? 'danger' : 'warning'}>
                      {st.isExpired ? 'Expirováno' : `Exp. ${formatCzDate(b.expirationDate)}`}
                    </Badge>
                  </div>
                );
              })}
            </div>
          )}

          {overdueReviews.length > 0 && (
            <div className="vet-app-surface">
              <strong style={{ fontSize: 15.5 }}>Prošlé kontroly medikace ({overdueReviews.length})</strong>
              {overdueReviews.map((r) => {
                const pat = patientMap.get(r.patientId);
                return (
                  <div
                    key={`${r.visitId}-${r.medicineName}`}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 8,
                      paddingTop: 8,
                      borderTop: '1px solid #f0f0f0',
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 14, fontWeight: 600 }}>
                        {pat ? `${pat.name} (${pat.uid})` : r.patientId}
                      </div>
                      <div style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>
                        {r.medicineName} · termín {formatCzDate(r.nextReviewDate)}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="vet-mobile-chip"
                      style={{ background: '#efeefc', color: '#4539c4', fontWeight: 600, boxShadow: 'none' }}
                      onClick={() => onStartVisit(r.patientId, pat?.clientId)}
                    >
                      <Stethoscope size={13} />
                      Návštěva
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {calendarAlerts.length > 0 && (
            <div className="vet-app-surface">
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <AlertTriangle size={16} color="#d97706" />
                <strong style={{ fontSize: 15.5 }}>Systémové & legislativní hlídání ({calendarAlerts.length})</strong>
              </div>
              {calendarAlerts.map((ev) => (
                <div
                  key={ev.id}
                  style={{ paddingTop: 8, borderTop: '1px solid #f0f0f0' }}
                >
                  <div style={{ fontSize: 14, fontWeight: 600 }}>{ev.title}</div>
                  {ev.description && (
                    <div style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>{ev.description}</div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Apple-Wallet-Style SPAYD QR & Document Detail Bottom Sheet */}
      <SlideoutDrawer
        open={Boolean(activeQrDoc)}
        onClose={() => setActiveQrDoc(null)}
        eyebrow="Doklad"
        title={activeQrDoc ? activeQrDoc.docNumber : 'Doklad'}
        subtitle={activeQrClient?.displayName}
        width={430}
        footer={
          <Button style={{ width: '100%', borderRadius: 16 }} onClick={() => setActiveQrDoc(null)}>
            Hotovo
          </Button>
        }
      >
        {activeQrDoc && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="vet-mobile-spayd-card">
              <span className="vet-badge vet-badge-info">Český bankovní SPAYD QR kód</span>
              <div
                style={{
                  background: '#ffffff',
                  padding: 14,
                  borderRadius: 20,
                  boxShadow: '0 4px 16px rgba(27,27,27,0.06)',
                }}
              >
                <QrCodeSvg value={activeQrDoc.spaydQr} size={200} />
              </div>
              <div className="tabular-nums" style={{ fontSize: 28, fontWeight: 700, color: 'var(--vet-text)' }}>
                {formatCzk(activeQrDoc.totalGross)}
              </div>
              <div style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>
                Variabilní symbol: <strong className="tabular-nums" style={{ color: 'var(--vet-text)' }}>{activeQrDoc.variableSymbol}</strong>
                <br />
                {PAYMENT_LABELS[activeQrDoc.paymentMethod] ?? activeQrDoc.paymentMethod} · {formatCzDate(activeQrDoc.issuedAt)}
              </div>
            </div>

            {onSendDocumentEmail && (
              <div className="vet-app-surface" style={{ gap: 10 }}>
                <strong style={{ fontSize: 14.5 }}>Odeslat doklad klientovi e-mailem</strong>
                <Input
                  type="email"
                  value={emailToInput}
                  onChange={(e) => setEmailToInput(e.target.value)}
                  placeholder="e-mail@klienta.cz"
                />
                <Button
                  type="button"
                  variant="secondary"
                  disabled={emailSending || !emailToInput.trim()}
                  style={{ width: '100%', minHeight: 44, borderRadius: 14 }}
                  onClick={async () => {
                    setEmailSending(true);
                    setEmailFeedback(null);
                    try {
                      const res = await onSendDocumentEmail(activeQrDoc.id, emailToInput.trim());
                      setEmailFeedback({
                        ok: true,
                        text: res.message ?? `Doklad ${activeQrDoc.docNumber} byl odeslán na ${emailToInput.trim()}.`,
                      });
                    } catch (err) {
                      setEmailFeedback({
                        ok: false,
                        text: err instanceof Error ? err.message : 'Odeslání e-mailem se nezdařilo.',
                      });
                    } finally {
                      setEmailSending(false);
                    }
                  }}
                >
                  <Mail size={15} />
                  {emailSending ? 'Odesílám…' : 'Odeslat e-mailem'}
                </Button>
                {emailFeedback && (
                  <div
                    className={`vet-badge ${emailFeedback.ok ? 'vet-badge-success' : 'vet-badge-danger'}`}
                    style={{ borderRadius: 12, padding: '8px 12px', whiteSpace: 'normal', lineHeight: 1.4 }}
                  >
                    {emailFeedback.text}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </SlideoutDrawer>
    </div>
  );
};
