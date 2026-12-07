import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  FileText,
  Mail,
  PawPrint,
  Pencil,
  Phone,
  Plus,
  Search,
  Stethoscope,
} from 'lucide-react';
import {
  applyCzechTypography,
  CATEGORY_LABELS,
  formatCzk,
  type CalendarEvent,
  type Client,
  type Patient,
} from '@vet360/shared-domain';
import {
  Badge,
  Button,
  Card,
  createApiClient,
  DataTable,
  formatCalendarLayer,
  formatCalendarStatus,
  formatClientType,
  formatDateCz,
  formatEetStatus,
  formatVisitStatus,
  RichTextSlashEditor,
  UnderlineTabs,
} from '@vet360/ui';
import { ClientFormDrawer } from './ClientFormDrawer.js';
import type { PatientVisitRecord } from './PatientProfilePage.js';

export interface ClientBillingDoc {
  id: string;
  docType: 'receipt' | 'invoice' | 'credit_note';
  docNumber: string;
  variableSymbol: string;
  clientId: string;
  patientId?: string;
  visitId?: string;
  totalNet: number;
  totalVat: number;
  totalGross: number;
  paymentMethod: 'cash' | 'card' | 'qr' | 'bank_transfer';
  eetStatus: string;
  dueDate?: string;
  paidAt?: string;
  bankMatchStatus: string;
  issuedAt: string;
}

export type InvoicePaymentStatus = 'paid' | 'pending' | 'overdue';

export function resolveInvoiceStatus(
  doc: ClientBillingDoc,
  todayIso = new Date().toISOString().slice(0, 10)
): InvoicePaymentStatus {
  if (
    Boolean(doc.paidAt) ||
    doc.bankMatchStatus === 'matched' ||
    doc.paymentMethod === 'cash' ||
    doc.paymentMethod === 'card'
  ) {
    return 'paid';
  }
  if (doc.dueDate && doc.dueDate.slice(0, 10) < todayIso) {
    return 'overdue';
  }
  return 'pending';
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'KL';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export const ClientProfilePage: React.FC<{
  client: Client;
  patients: Patient[];
  calendarEvents: CalendarEvent[];
  m01Enabled: boolean;
  m04Enabled: boolean;
  existingCities?: string[];
  api: ReturnType<typeof createApiClient>;
  onBack: () => void;
  onUpdated: (client: Client) => void;
  onOpenPatient: (patient: Patient) => void;
  onCreatePatientForClient: (clientId: string) => void;
  onStartVisit: () => void;
}> = ({
  client,
  patients,
  calendarEvents,
  m01Enabled,
  m04Enabled,
  existingCities = [],
  api,
  onBack,
  onUpdated,
  onOpenPatient,
  onCreatePatientForClient,
  onStartVisit,
}) => {
  const [activeTab, setActiveTab] = useState<string>('overview');
  const [infoExpanded, setInfoExpanded] = useState(true);
  const [editDrawerOpen, setEditDrawerOpen] = useState(false);

  const [notesDraft, setNotesDraft] = useState(client.notes ?? '');
  const [savingNotes, setSavingNotes] = useState(false);
  const [noteStatus, setNoteStatus] = useState<string | null>(null);

  const [docs, setDocs] = useState<ClientBillingDoc[]>([]);
  const [visits, setVisits] = useState<PatientVisitRecord[]>([]);
  const [loadingRelated, setLoadingRelated] = useState(false);

  const [docStatusFilter, setDocStatusFilter] = useState<'all' | InvoicePaymentStatus>('all');
  const [docSearch, setDocSearch] = useState('');
  const [historyFilter, setHistoryFilter] = useState<'all' | 'visit' | 'billing' | 'calendar'>(
    'all'
  );
  const [historySearch, setHistorySearch] = useState('');

  useEffect(() => {
    setActiveTab('overview');
    setNotesDraft(client.notes ?? '');
    setNoteStatus(null);
    setDocStatusFilter('all');
    setDocSearch('');
    setHistoryFilter('all');
    setHistorySearch('');

    let cancelled = false;
    setLoadingRelated(true);
    Promise.all([
      m04Enabled
        ? api
            .get<{ documents: ClientBillingDoc[] }>(
              `/api/v1/m04/documents?clientId=${encodeURIComponent(client.id)}`
            )
            .catch(() => ({ documents: [] }))
        : Promise.resolve({ documents: [] }),
      m01Enabled
        ? api
            .get<{ visits: PatientVisitRecord[] }>(
              `/api/v1/m01/visits?clientId=${encodeURIComponent(client.id)}`
            )
            .catch(() => ({ visits: [] }))
        : Promise.resolve({ visits: [] }),
    ])
      .then(([docRes, visitRes]) => {
        if (!cancelled) {
          setDocs(docRes.documents ?? []);
          setVisits(visitRes.visits ?? []);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingRelated(false);
      });
    return () => {
      cancelled = true;
    };
  }, [api, client.id, m01Enabled, m04Enabled]);

  const ownerPatients = useMemo(
    () => patients.filter((p) => p.clientId === client.id),
    [client.id, patients]
  );

  const patientNameMap = useMemo(
    () => new Map(ownerPatients.map((p) => [p.id, p.name])),
    [ownerPatients]
  );

  const clientEvents = useMemo(
    () =>
      calendarEvents
        .filter((e) => e.clientId === client.id)
        .sort((a, b) => b.startAt.localeCompare(a.startAt)),
    [calendarEvents, client.id]
  );

  const financialSummary = useMemo(() => {
    const todayIso = new Date().toISOString().slice(0, 10);
    let totalSpent = 0;
    let paidTotal = 0;
    let pendingTotal = 0;
    let pendingCount = 0;
    let overdueTotal = 0;
    let overdueCount = 0;

    const enriched = docs.map((d) => {
      const paymentStatus = resolveInvoiceStatus(d, todayIso);
      totalSpent += d.totalGross;
      if (paymentStatus === 'paid') {
        paidTotal += d.totalGross;
      } else if (paymentStatus === 'overdue') {
        overdueTotal += d.totalGross;
        overdueCount += 1;
      } else {
        pendingTotal += d.totalGross;
        pendingCount += 1;
      }
      return { ...d, paymentStatus };
    });

    return {
      totalSpent,
      paidTotal,
      pendingTotal,
      pendingCount,
      overdueTotal,
      overdueCount,
      enrichedDocs: enriched,
    };
  }, [docs]);

  const filteredDocs = useMemo(() => {
    const q = docSearch.trim().toLowerCase();
    return financialSummary.enrichedDocs.filter((d) => {
      if (docStatusFilter !== 'all' && d.paymentStatus !== docStatusFilter) return false;
      if (!q) return true;
      return `${d.docNumber} ${d.variableSymbol} ${patientNameMap.get(d.patientId ?? '') ?? ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [docSearch, docStatusFilter, financialSummary.enrichedDocs, patientNameMap]);

  const timelineItems = useMemo(() => {
    const items: Array<{
      id: string;
      kind: 'visit' | 'billing' | 'calendar';
      dateIso: string;
      title: string;
      subtitle: string;
      badge: string;
      tone: 'success' | 'info' | 'warning' | 'danger';
    }> = [];

    for (const v of visits) {
      const petName = patientNameMap.get(v.patientId) ?? 'Pacient';
      items.push({
        id: `v-${v.id}`,
        kind: 'visit',
        dateIso: v.visitDate,
        title: `${v.visitNumber} · ${petName} — ${v.diagnosisText || 'Vyšetření'}`,
        subtitle: v.clientInstructions || v.clinicalFindings || v.anamnesis || 'Klinický záznam',
        badge: formatVisitStatus(v.status),
        tone: v.status === 'completed' ? 'success' : 'info',
      });
    }

    for (const d of financialSummary.enrichedDocs) {
      items.push({
        id: `d-${d.id}`,
        kind: 'billing',
        dateIso: d.issuedAt,
        title: `${d.docNumber} · ${formatCzk(d.totalGross)}`,
        subtitle: `VS ${d.variableSymbol}${d.dueDate ? ` · splatnost ${formatDateCz(d.dueDate)}` : ''}`,
        badge:
          d.paymentStatus === 'paid'
            ? 'Zaplaceno'
            : d.paymentStatus === 'overdue'
              ? 'Po splatnosti'
              : 'Čeká na úhradu',
        tone:
          d.paymentStatus === 'paid'
            ? 'success'
            : d.paymentStatus === 'overdue'
              ? 'danger'
              : 'warning',
      });
    }

    for (const ev of clientEvents) {
      items.push({
        id: `e-${ev.id}`,
        kind: 'calendar',
        dateIso: ev.startAt,
        title: ev.title,
        subtitle: formatCalendarLayer(ev.layer),
        badge: formatCalendarStatus(ev.status),
        tone: ev.status === 'completed' ? 'success' : 'info',
      });
    }

    items.sort((a, b) => b.dateIso.localeCompare(a.dateIso));
    return items;
  }, [clientEvents, financialSummary.enrichedDocs, patientNameMap, visits]);

  const filteredTimeline = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return timelineItems.filter((it) => {
      if (historyFilter !== 'all' && it.kind !== historyFilter) return false;
      if (!q) return true;
      return `${it.title} ${it.subtitle}`.toLowerCase().includes(q);
    });
  }, [historyFilter, historySearch, timelineItems]);

  const notesDirty = notesDraft.trim() !== (client.notes ?? '').trim();

  const saveClientNotes = async () => {
    setSavingNotes(true);
    setNoteStatus(null);
    try {
      const res = await api.patch<{ client: Client }>(`/api/v1/clients/${client.id}`, {
        notes: notesDraft,
      });
      onUpdated(res.client);
      setNotesDraft(res.client.notes ?? '');
      setNoteStatus('Poznámky klienta uloženy.');
    } finally {
      setSavingNotes(false);
    }
  };

  const unpaidDocs = financialSummary.enrichedDocs.filter((d) => d.paymentStatus !== 'paid');

  return (
    <div>
      {/* Brevo Contact Header */}
      <div className="vet-profile-header">
        <div className="vet-profile-identity">
          <button
            type="button"
            className="vet-profile-back-btn"
            onClick={onBack}
            title="Zpět na seznam klientů"
            aria-label="Zpět na seznam klientů"
          >
            <ArrowLeft size={20} />
          </button>
          <div className="vet-profile-avatar">{getInitials(client.displayName)}</div>
          <div style={{ minWidth: 0 }}>
            <h1 style={{ margin: 0, fontSize: 26, fontWeight: 700, letterSpacing: '-0.02em' }}>
              {client.displayName}
            </h1>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 13.5,
                color: 'var(--vet-text-muted)',
                marginTop: 2,
              }}
            >
              <span>{formatClientType(client.type)}</span>
              {client.billingAddress.city && <span>· {client.billingAddress.city}</span>}
              {client.phone && <span>· {client.phone}</span>}
            </div>
          </div>
        </div>
      </div>

      {/* Unified Tab + Quick-Action Bar */}
      <div className="vet-profile-top-bar">
        <UnderlineTabs
          activeId={activeTab}
          onChange={setActiveTab}
          tabs={[
            { id: 'overview', label: 'Přehled' },
            { id: 'billing', label: 'Faktury a útraty', count: docs.length },
            { id: 'patients', label: 'Zvířata', count: ownerPatients.length },
            { id: 'history', label: 'Historie', count: timelineItems.length },
            { id: 'notes', label: 'Poznámky' },
          ]}
        />

        <div className="vet-profile-actions-bar no-print">
          <button
            type="button"
            className="vet-profile-quick-btn"
            onClick={() => setEditDrawerOpen(true)}
          >
            <span className="vet-profile-quick-icon">
              <Pencil size={17} />
            </span>
            <span>Upravit</span>
          </button>
          <button
            type="button"
            className="vet-profile-quick-btn"
            onClick={() => setActiveTab('notes')}
          >
            <span className="vet-profile-quick-icon">
              <FileText size={17} />
            </span>
            <span>Poznámka</span>
          </button>
          {client.phone && (
            <a href={`tel:${client.phone}`} className="vet-profile-quick-btn">
              <span className="vet-profile-quick-icon">
                <Phone size={17} />
              </span>
              <span>Zavolat</span>
            </a>
          )}
          {client.email && (
            <a href={`mailto:${client.email}`} className="vet-profile-quick-btn">
              <span className="vet-profile-quick-icon">
                <Mail size={17} />
              </span>
              <span>E-mail</span>
            </a>
          )}
          <button
            type="button"
            className="vet-profile-quick-btn"
            onClick={() => onCreatePatientForClient(client.id)}
          >
            <span className="vet-profile-quick-icon">
              <PawPrint size={17} />
            </span>
            <span>Nové zvíře</span>
          </button>
          {m01Enabled && (
            <button type="button" className="vet-profile-quick-btn" onClick={onStartVisit}>
              <span className="vet-profile-quick-icon">
                <Stethoscope size={17} />
              </span>
              <span>Návštěva</span>
            </button>
          )}
        </div>
      </div>

      {/* TAB 1: Overview (Brevo 3-Column Layout) */}
      {activeTab === 'overview' && (
        <div className="vet-profile-grid">
          {/* LEFT: Payment status + Contact attributes */}
          <div className="vet-profile-col">
            <Card title="Platební bilance">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {financialSummary.overdueCount > 0 ? (
                    <Badge tone="danger">
                      Po splatnosti ({financialSummary.overdueCount})
                    </Badge>
                  ) : financialSummary.pendingCount > 0 ? (
                    <Badge tone="warning">
                      Čeká na úhradu ({financialSummary.pendingCount})
                    </Badge>
                  ) : (
                    <Badge tone="success">Vše uhrazeno</Badge>
                  )}
                </div>
                <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>
                  Celkem vystaveno {docs.length} dokladů za{' '}
                  <strong style={{ color: 'var(--vet-text)' }}>
                    {formatCzk(financialSummary.totalSpent)}
                  </strong>
                  .
                </div>
              </div>
            </Card>

            <Card
              title="Informace"
              action={
                <button
                  type="button"
                  className="vet-rt-tool-btn"
                  onClick={() => setInfoExpanded((v) => !v)}
                  aria-label="Sbalit / rozbalit informace"
                >
                  {infoExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </button>
              }
            >
              {infoExpanded && (
                <div className="vet-attr-list">
                  <div className="vet-attr-row">
                    <span className="vet-attr-label">Typ klienta</span>
                    <span className="vet-attr-value">{formatClientType(client.type)}</span>
                  </div>
                  <div className="vet-attr-row">
                    <span className="vet-attr-label">Telefon</span>
                    <span className="vet-attr-value">{client.phone || '—'}</span>
                  </div>
                  {client.phoneSecondary && (
                    <div className="vet-attr-row">
                      <span className="vet-attr-label">Další telefon</span>
                      <span className="vet-attr-value">{client.phoneSecondary}</span>
                    </div>
                  )}
                  <div className="vet-attr-row">
                    <span className="vet-attr-label">E-mail</span>
                    <span className="vet-attr-value">{client.email || 'Neuveden'}</span>
                  </div>
                  {client.fax && (
                    <div className="vet-attr-row">
                      <span className="vet-attr-label">Fax</span>
                      <span className="vet-attr-value">{client.fax}</span>
                    </div>
                  )}
                  {client.dataBoxId && (
                    <div className="vet-attr-row">
                      <span className="vet-attr-label">Datová schránka</span>
                      <span className="vet-attr-value tabular-nums">{client.dataBoxId}</span>
                    </div>
                  )}
                  {client.website && (
                    <div className="vet-attr-row">
                      <span className="vet-attr-label">Web</span>
                      <span className="vet-attr-value">
                        <a
                          href={client.website.startsWith('http') ? client.website : `https://${client.website}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{ color: 'var(--vet-iris)', textDecoration: 'none' }}
                        >
                          {client.website}
                        </a>
                      </span>
                    </div>
                  )}
                  <div className="vet-attr-row">
                    <span className="vet-attr-label">Fakturační adresa</span>
                    <span className="vet-attr-value">
                      {[
                        client.billingAddress.street,
                        [client.billingAddress.zip, client.billingAddress.city].filter(Boolean).join(' '),
                      ]
                        .filter(Boolean)
                        .join(', ') || '—'}
                    </span>
                  </div>
                  {client.fieldAddress && (
                    <div className="vet-attr-row">
                      <span className="vet-attr-label">Adresa výjezdu / stáje</span>
                      <span className="vet-attr-value">
                        {[
                          client.fieldAddress.street,
                          [client.fieldAddress.zip, client.fieldAddress.city].filter(Boolean).join(' '),
                        ]
                          .filter(Boolean)
                          .join(', ')}
                      </span>
                    </div>
                  )}
                  {(client.ico || client.dic) && (
                    <div className="vet-attr-row">
                      <span className="vet-attr-label">IČO / DIČ</span>
                      <span className="vet-attr-value tabular-nums">
                        {client.ico ?? '—'}
                        {client.dic ? ` · ${client.dic}` : ''}
                      </span>
                    </div>
                  )}
                  {client.farmNumber && (
                    <div className="vet-attr-row">
                      <span className="vet-attr-label">Číslo hospodářství (ÚEHz)</span>
                      <span className="vet-attr-value tabular-nums">{client.farmNumber}</span>
                    </div>
                  )}
                  {client.bankAccount && (
                    <div className="vet-attr-row">
                      <span className="vet-attr-label">Bankovní účet</span>
                      <span className="vet-attr-value tabular-nums">{client.bankAccount}</span>
                    </div>
                  )}
                  {client.dueDays !== undefined && (
                    <div className="vet-attr-row">
                      <span className="vet-attr-label">Splatnost faktur</span>
                      <span className="vet-attr-value tabular-nums">{client.dueDays} dnů</span>
                    </div>
                  )}
                  {client.tags && client.tags.length > 0 && (
                    <div className="vet-attr-row">
                      <span className="vet-attr-label">CRM štítky</span>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                        {client.tags.map((t) => (
                          <Badge key={t} tone="info">
                            {t}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  )}
                  {client.arrivalNote && (
                    <div className="vet-attr-row">
                      <span className="vet-attr-label">Příjezd a brána</span>
                      <span className="vet-attr-value">
                        {applyCzechTypography(client.arrivalNote)}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </Card>
          </div>

          {/* CENTER: 4 Financial KPIs + Recent Timeline */}
          <div className="vet-profile-col">
            <Card
              title="Útraty a fakturace"
              action={
                <Button
                  type="button"
                  variant="tertiary"
                  size="sm"
                  onClick={() => setActiveTab('billing')}
                >
                  Přehled dokladů
                </Button>
              }
            >
              <div className="vet-kpi-strip">
                <div className="vet-kpi-cell">
                  <span className="vet-kpi-label">Celková útrata</span>
                  <span className="vet-kpi-value tabular-nums">
                    {formatCzk(financialSummary.totalSpent)}
                  </span>
                </div>
                <div className="vet-kpi-cell">
                  <span className="vet-kpi-label">Zaplaceno</span>
                  <span
                    className="vet-kpi-value tabular-nums"
                    style={{ color: 'var(--vet-forest)' }}
                  >
                    {formatCzk(financialSummary.paidTotal)}
                  </span>
                </div>
                <div className="vet-kpi-cell">
                  <span className="vet-kpi-label">
                    Čekající ({financialSummary.pendingCount})
                  </span>
                  <span className="vet-kpi-value tabular-nums">
                    {formatCzk(financialSummary.pendingTotal)}
                  </span>
                </div>
                <div className="vet-kpi-cell">
                  <span className="vet-kpi-label">
                    Po splatnosti ({financialSummary.overdueCount})
                  </span>
                  <span
                    className="vet-kpi-value tabular-nums"
                    style={{
                      color:
                        financialSummary.overdueTotal > 0
                          ? 'var(--vet-danger)'
                          : 'var(--vet-text)',
                    }}
                  >
                    {formatCzk(financialSummary.overdueTotal)}
                  </span>
                </div>
              </div>
            </Card>

            <Card
              title="Nedávná historie"
              action={
                <Button
                  type="button"
                  variant="tertiary"
                  size="sm"
                  onClick={() => setActiveTab('history')}
                >
                  Zobrazit vše ({timelineItems.length})
                </Button>
              }
            >
              {loadingRelated ? (
                <div style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>
                  Načítám historii…
                </div>
              ) : timelineItems.length === 0 ? (
                <div style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>
                  Zatím nejsou žádné návštěvy ani faktury.
                </div>
              ) : (
                <div className="vet-timeline">
                  {timelineItems.slice(0, 6).map((item) => (
                    <div key={item.id} className="vet-timeline-item">
                      <span className="vet-timeline-dot" />
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: 10,
                          flexWrap: 'wrap',
                        }}
                      >
                        <strong style={{ fontSize: 14 }}>{item.title}</strong>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <Badge tone={item.tone}>{item.badge}</Badge>
                          <span style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>
                            {formatDateCz(item.dateIso)}
                          </span>
                        </div>
                      </div>
                      <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>
                        {applyCzechTypography(item.subtitle)}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          {/* RIGHT: Contact Persons + Associated Animals + Unpaid Invoices */}
          <div className="vet-profile-col vet-profile-col-right">
            <Card
              title={`Kontaktní osoby (${client.contactPersons?.length ?? 0})`}
              action={
                <button
                  type="button"
                  className="vet-rt-tool-btn"
                  title="Přidat nebo upravit kontaktní osoby"
                  onClick={() => setEditDrawerOpen(true)}
                >
                  <Plus size={15} />
                </button>
              }
            >
              {!client.contactPersons || client.contactPersons.length === 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>
                    Zatím bez evidovaných kontaktních osob.
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setEditDrawerOpen(true)}
                  >
                    + Přidat kontakt
                  </Button>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {client.contactPersons.map((cp) => (
                    <div
                      key={cp.id}
                      style={{
                        padding: 12,
                        borderRadius: 10,
                        border: '1px solid var(--vet-border-subtle)',
                        background: '#fafafa',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 4,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: 14.5 }}>{cp.fullName}</strong>
                        {cp.isPrimary && <Badge tone="info">Hlavní</Badge>}
                      </div>
                      {cp.role && (
                        <div style={{ fontSize: 13, color: 'var(--vet-text-muted)', fontWeight: 500 }}>
                          {cp.role}
                        </div>
                      )}
                      {cp.phone && (
                        <a
                          href={`tel:${cp.phone}`}
                          style={{ fontSize: 13.5, color: 'var(--vet-iris)', textDecoration: 'none' }}
                        >
                          {cp.phone}
                        </a>
                      )}
                      {cp.phoneSecondary && (
                        <a
                          href={`tel:${cp.phoneSecondary}`}
                          style={{ fontSize: 13, color: 'var(--vet-text-muted)', textDecoration: 'none' }}
                        >
                          {cp.phoneSecondary}
                        </a>
                      )}
                      {cp.email && (
                        <a
                          href={`mailto:${cp.email}`}
                          style={{ fontSize: 13, color: 'var(--vet-iris)', textDecoration: 'none' }}
                        >
                          {cp.email}
                        </a>
                      )}
                      {cp.notes && (
                        <div
                          style={{
                            marginTop: 4,
                            paddingTop: 6,
                            borderTop: '1px solid var(--vet-border-subtle)',
                            fontSize: 12.5,
                            color: 'var(--vet-text-muted)',
                            lineHeight: 1.4,
                          }}
                        >
                          {cp.notes}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card
              title={`Zvířata majitele (${ownerPatients.length})`}
              action={
                <button
                  type="button"
                  className="vet-rt-tool-btn"
                  title="Přidat zvíře tomuto klientovi"
                  onClick={() => onCreatePatientForClient(client.id)}
                >
                  <Plus size={15} />
                </button>
              }
            >
              {ownerPatients.length === 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>
                    Tento majitel zatím nemá evidované žádné zvíře.
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => onCreatePatientForClient(client.id)}
                  >
                    + Přidat zvíře
                  </Button>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {ownerPatients.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className="vet-assoc-item"
                      onClick={() => onOpenPatient(p)}
                    >
                      <strong style={{ fontSize: 14, color: 'var(--vet-iris)' }}>{p.name}</strong>
                      <span style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>
                        {p.speciesName}
                        {p.breed ? ` · ${p.breed}` : ''}
                      </span>
                      <span
                        className="tabular-nums"
                        style={{ fontSize: 12, color: 'var(--vet-text-muted)' }}
                      >
                        {p.uid}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </Card>

            <Card title="Neuhrazené doklady">
              {unpaidDocs.length === 0 ? (
                <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>
                  Žádné čekající ani neuhrazené faktury.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {unpaidDocs.map((d) => (
                    <div
                      key={d.id}
                      style={{
                        padding: 10,
                        borderRadius: 10,
                        border: '1px solid var(--vet-border)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 4,
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: 8,
                        }}
                      >
                        <strong className="tabular-nums">{d.docNumber}</strong>
                        <Badge tone={d.paymentStatus === 'overdue' ? 'danger' : 'warning'}>
                          {d.paymentStatus === 'overdue' ? 'Po splatnosti' : 'Čeká na úhradu'}
                        </Badge>
                      </div>
                      <div style={{ fontSize: 13.5, fontWeight: 600 }} className="tabular-nums">
                        {formatCzk(d.totalGross)}
                      </div>
                      <div style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>
                        VS {d.variableSymbol}
                        {d.dueDate ? ` · splatnost ${formatDateCz(d.dueDate)}` : ''}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </div>
      )}

      {/* TAB 2: Invoices & Spending */}
      {activeTab === 'billing' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="vet-filter-pills">
            {(
              [
                ['all', `Vše (${financialSummary.enrichedDocs.length})`],
                ['paid', 'Zaplaceno'],
                ['pending', `Čeká na úhradu (${financialSummary.pendingCount})`],
                ['overdue', `Po splatnosti (${financialSummary.overdueCount})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`vet-filter-pill ${
                  docStatusFilter === key ? 'vet-filter-pill-active' : ''
                }`}
                onClick={() => setDocStatusFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>

          <DataTable
            rows={filteredDocs}
            rowKey={(d) => d.id}
            paginated
            searchValue={docSearch}
            onSearchChange={setDocSearch}
            searchPlaceholder="Hledat číslo dokladu nebo VS…"
            toolbarLeft={
              <span className="vet-badge vet-badge-neutral tabular-nums">
                {filteredDocs.length} dokladů
              </span>
            }
            emptyText="Žádné doklady neodpovídají filtru."
            columns={[
              {
                key: 'docNumber',
                header: 'Číslo dokladu',
                locked: true,
                sortValue: (d) => d.docNumber,
                render: (d) => <strong className="tabular-nums">{d.docNumber}</strong>,
              },
              {
                key: 'status',
                header: 'Stav úhrady',
                sortValue: (d) => d.paymentStatus,
                render: (d) =>
                  d.paymentStatus === 'paid' ? (
                    <Badge tone="success">Zaplaceno</Badge>
                  ) : d.paymentStatus === 'overdue' ? (
                    <Badge tone="danger">Po splatnosti</Badge>
                  ) : (
                    <Badge tone="warning">Čeká na úhradu</Badge>
                  ),
              },
              {
                key: 'issued',
                header: 'Vystaveno',
                sortValue: (d) => d.issuedAt,
                render: (d) => formatDateCz(d.issuedAt),
              },
              {
                key: 'due',
                header: 'Splatnost',
                sortValue: (d) => d.dueDate ?? '',
                render: (d) => (d.dueDate ? formatDateCz(d.dueDate) : '—'),
              },
              {
                key: 'vs',
                header: 'VS',
                numeric: true,
                sortValue: (d) => d.variableSymbol,
                render: (d) => d.variableSymbol,
              },
              {
                key: 'eet',
                header: 'EET 2.0',
                render: (d) => <Badge tone="neutral">{formatEetStatus(d.eetStatus)}</Badge>,
              },
              {
                key: 'amount',
                header: 'Částka vč. DPH',
                numeric: true,
                sortValue: (d) => d.totalGross,
                render: (d) => <strong>{formatCzk(d.totalGross)}</strong>,
              },
            ]}
          />
        </div>
      )}

      {/* TAB 3: Animals of this Client */}
      {activeTab === 'patients' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Button
              type="button"
              size="sm"
              onClick={() => onCreatePatientForClient(client.id)}
            >
              + Přidat zvíře tomuto majiteli
            </Button>
          </div>
          <DataTable
            rows={ownerPatients}
            rowKey={(p) => p.id}
            onRowClick={onOpenPatient}
            paginated
            emptyText="Majitel zatím nemá evidované žádné zvíře."
            columns={[
              {
                key: 'name',
                header: 'Pacient',
                locked: true,
                sortValue: (p) => p.name,
                render: (p) => (
                  <div>
                    <strong>{p.name}</strong>
                    <div style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>
                      {p.speciesName}
                      {p.breed ? ` · ${p.breed}` : ''}
                    </div>
                  </div>
                ),
              },
              {
                key: 'uid',
                header: 'Interní UID',
                numeric: true,
                sortValue: (p) => p.uid,
                render: (p) => p.uid,
              },
              {
                key: 'category',
                header: 'Kategorie',
                sortValue: (p) => CATEGORY_LABELS[p.category],
                render: (p) => <Badge tone="info">{CATEGORY_LABELS[p.category]}</Badge>,
              },
            ]}
          />
        </div>
      )}

      {/* TAB 4: Full Activity History */}
      {activeTab === 'history' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 960 }}>
          <div className="vet-filter-pills">
            {(
              [
                ['all', 'Vše'],
                ['visit', 'Návštěvy'],
                ['billing', 'Fakturace'],
                ['calendar', 'Kalendář'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                className={`vet-filter-pill ${
                  historyFilter === k ? 'vet-filter-pill-active' : ''
                }`}
                onClick={() => setHistoryFilter(k)}
              >
                {label}
              </button>
            ))}
          </div>

          <div style={{ position: 'relative', maxWidth: 420 }}>
            <Search
              size={15}
              style={{
                position: 'absolute',
                left: 12,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--vet-text-muted)',
                pointerEvents: 'none',
              }}
            />
            <input
              className="vet-input"
              value={historySearch}
              onChange={(e) => setHistorySearch(e.target.value)}
              placeholder="Hledat podle zvířete, diagnózy nebo dokladu…"
              style={{ paddingLeft: 36, height: 38, borderRadius: 999 }}
            />
          </div>

          <Card title={`Časová osa (${filteredTimeline.length})`}>
            {filteredTimeline.length === 0 ? (
              <div style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>
                Žádné záznamy neodpovídají filtru.
              </div>
            ) : (
              <div className="vet-timeline">
                {filteredTimeline.map((item) => (
                  <div key={item.id} className="vet-timeline-item">
                    <span className="vet-timeline-dot" />
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 10,
                        flexWrap: 'wrap',
                      }}
                    >
                      <strong style={{ fontSize: 14 }}>{item.title}</strong>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <Badge tone={item.tone}>{item.badge}</Badge>
                        <span style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>
                          {formatDateCz(item.dateIso)}
                        </span>
                      </div>
                    </div>
                    <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>
                      {applyCzechTypography(item.subtitle)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* TAB 5: Client Notes (RichTextSlashEditor) */}
      {activeTab === 'notes' && (
        <div style={{ maxWidth: 960 }}>
          <Card
            title="Poznámky ke klientovi / stáji"
            subtitle="Podporuje formátování, diktování hlasem i „/“ příkazy."
            action={
              <Button
                type="button"
                variant={notesDirty ? 'primary' : 'secondary'}
                size="sm"
                disabled={savingNotes || !notesDirty}
                onClick={saveClientNotes}
              >
                {savingNotes ? 'Ukládám…' : 'Uložit'}
              </Button>
            }
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <RichTextSlashEditor
                value={notesDraft}
                onChange={(html) => {
                  setNotesDraft(html);
                  if (noteStatus) setNoteStatus(null);
                }}
                minHeight={300}
                placeholder="Poznámky k dohodám, preferencím fakturace, příjezdu do stáje…"
              />
              {noteStatus && (
                <div style={{ fontSize: 13, color: 'var(--vet-forest)', fontWeight: 600 }}>
                  {noteStatus}
                </div>
              )}
            </div>
          </Card>
        </div>
      )}
      <ClientFormDrawer
        open={editDrawerOpen}
        onClose={() => setEditDrawerOpen(false)}
        existingCities={existingCities}
        api={api}
        initialClient={client}
        onSaved={(updated) => {
          onUpdated(updated);
          setNotesDraft(updated.notes ?? '');
        }}
      />
    </div>
  );
};
