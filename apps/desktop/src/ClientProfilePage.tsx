import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Mail,
  PawPrint,
  Pencil,
  Phone,
  Plus,
  Search,
  Stethoscope,
  Trash2,
} from 'lucide-react';
import {
  applyCzechTypography,
  CATEGORY_LABELS,
  formatContactChannelHref,
  formatCzk,
  resolveContactEmails,
  resolveContactPhones,
  SOCIAL_PLATFORM_LABELS,
  type CalendarEvent,
  type Client,
  type ClientContactPerson,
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
  ProfileBlockBoard,
  RichTextSlashEditor,
  SpeciesIcon,
  Textarea,
  UnderlineTabs,
  type ProfileBlockDef,
} from '@vet360/ui';
import { ClientFormDrawer, htmlToPlainText } from './ClientFormDrawer.js';
import { ContactPersonDrawer } from './ContactPersonDrawer.js';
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

export interface ClientVisitRequest {
  id: string;
  clientId: string;
  patientId?: string;
  preferredDate: string;
  priority: 'acute' | 'normal';
  reason: string;
  status: 'pending' | 'accepted' | 'rejected' | 'scheduled';
}

export const ClientProfilePage: React.FC<{
  client: Client;
  patients: Patient[];
  calendarEvents: CalendarEvent[];
  m01Enabled: boolean;
  m02Enabled?: boolean;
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
  m02Enabled = false,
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
  const [contactGroupOpen, setContactGroupOpen] = useState(true);
  const [addressGroupOpen, setAddressGroupOpen] = useState(true);
  const [billingGroupOpen, setBillingGroupOpen] = useState(
    () =>
      client.type !== 'person' ||
      Boolean(client.ico || client.dic || client.farmNumber || client.bankAccount || client.dueDays)
  );
  const [overviewTimelineFilter, setOverviewTimelineFilter] = useState<
    'all' | 'visit' | 'billing' | 'calendar'
  >('all');
  const [editDrawerOpen, setEditDrawerOpen] = useState(false);
  const [editDrawerFocus, setEditDrawerFocus] = useState<'general' | 'contacts'>('general');
  const [contactDrawerOpen, setContactDrawerOpen] = useState(false);
  const [editingContact, setEditingContact] = useState<ClientContactPerson | null>(null);

  const openEditDrawer = (focus: 'general' | 'contacts' = 'general') => {
    setEditDrawerFocus(focus);
    setEditDrawerOpen(true);
  };

  const openContactDrawer = (contact: ClientContactPerson | null = null) => {
    setEditingContact(contact);
    setContactDrawerOpen(true);
  };

  const handleDeleteContact = async (contactId: string) => {
    const nextContacts = (client.contactPersons ?? []).filter((cp) => cp.id !== contactId);
    const res = await api.patch<{ client: Client }>(`/api/v1/clients/${client.id}`, {
      contactPersons: nextContacts,
    });
    onUpdated(res.client);
  };

  const [quickNoteDraft, setQuickNoteDraft] = useState(() => htmlToPlainText(client.notes));
  const [notesDraft, setNotesDraft] = useState(client.notes ?? '');
  const [savingNotes, setSavingNotes] = useState(false);
  const [noteStatus, setNoteStatus] = useState<string | null>(null);

  const [docs, setDocs] = useState<ClientBillingDoc[]>([]);
  const [visits, setVisits] = useState<PatientVisitRecord[]>([]);
  const [visitRequests, setVisitRequests] = useState<ClientVisitRequest[]>([]);
  const [loadingRelated, setLoadingRelated] = useState(false);

  const [docStatusFilter, setDocStatusFilter] = useState<'all' | InvoicePaymentStatus>('all');
  const [docSearch, setDocSearch] = useState('');
  const [historyFilter, setHistoryFilter] = useState<'all' | 'visit' | 'billing' | 'calendar'>(
    'all'
  );
  const [historySearch, setHistorySearch] = useState('');

  useEffect(() => {
    setActiveTab('overview');
    setContactDrawerOpen(false);
    setEditingContact(null);
    setQuickNoteDraft(htmlToPlainText(client.notes));
    setNotesDraft(client.notes ?? '');
    setNoteStatus(null);
    setDocStatusFilter('all');
    setDocSearch('');
    setHistoryFilter('all');
    setHistorySearch('');
    setOverviewTimelineFilter('all');
    setBillingGroupOpen(
      client.type !== 'person' ||
        Boolean(client.ico || client.dic || client.farmNumber || client.bankAccount || client.dueDays)
    );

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
      m02Enabled
        ? api
            .get<{ requests: ClientVisitRequest[] }>('/api/v1/m02/visit-requests')
            .catch(() => ({ requests: [] }))
        : Promise.resolve({ requests: [] }),
    ])
      .then(([docRes, visitRes, reqRes]) => {
        if (!cancelled) {
          setDocs(docRes.documents ?? []);
          setVisits(visitRes.visits ?? []);
          setVisitRequests(
            (reqRes.requests ?? []).filter((r) => r.clientId === client.id)
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingRelated(false);
      });
    return () => {
      cancelled = true;
    };
  }, [api, client.id, m01Enabled, m02Enabled, m04Enabled]);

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

  const quickNoteDirty = quickNoteDraft.trim() !== htmlToPlainText(client.notes);
  const notesDirty = notesDraft.trim() !== (client.notes ?? '').trim();

  const saveQuickNote = async () => {
    setSavingNotes(true);
    setNoteStatus(null);
    try {
      const res = await api.patch<{ client: Client }>(`/api/v1/clients/${client.id}`, {
        notes: quickNoteDraft,
      });
      onUpdated(res.client);
      setQuickNoteDraft(htmlToPlainText(res.client.notes));
      setNotesDraft(res.client.notes ?? '');
      setNoteStatus('Poznámka uložena.');
    } finally {
      setSavingNotes(false);
    }
  };

  const saveClientNotes = async () => {
    setSavingNotes(true);
    setNoteStatus(null);
    try {
      const res = await api.patch<{ client: Client }>(`/api/v1/clients/${client.id}`, {
        notes: notesDraft,
      });
      onUpdated(res.client);
      setQuickNoteDraft(htmlToPlainText(res.client.notes));
      setNotesDraft(res.client.notes ?? '');
      setNoteStatus('Poznámky klienta uloženy.');
    } finally {
      setSavingNotes(false);
    }
  };

  const unpaidDocs = financialSummary.enrichedDocs.filter((d) => d.paymentStatus !== 'paid');

  const overviewTimeline = useMemo(
    () =>
      overviewTimelineFilter === 'all'
        ? timelineItems
        : timelineItems.filter((it) => it.kind === overviewTimelineFilter),
    [overviewTimelineFilter, timelineItems]
  );

  const paymentMethodLabel = (m?: Client['preferredPaymentMethod']) => {
    if (m === 'cash') return 'Hotově';
    if (m === 'card') return 'Kartou';
    if (m === 'qr') return 'QR platba';
    if (m === 'bank_transfer') return 'Bankovní převod';
    return undefined;
  };

  return (
    <div>
      {/* 2-Tier Brevo CRM Header */}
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
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <h1 style={{ margin: 0, fontSize: 26, fontWeight: 700, letterSpacing: '-0.02em' }}>
                {client.displayName}
              </h1>
              {financialSummary.overdueCount > 0 ? (
                <Badge tone="danger">Po splatnosti ({financialSummary.overdueCount})</Badge>
              ) : financialSummary.pendingCount > 0 ? (
                <Badge tone="warning">Čeká na úhradu ({financialSummary.pendingCount})</Badge>
              ) : docs.length > 0 ? (
                <Badge tone="success">Vše uhrazeno</Badge>
              ) : null}
              {client.tags?.map((t) => (
                <Badge key={t} tone="info">
                  {t}
                </Badge>
              ))}
            </div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 13.5,
                color: 'var(--vet-text-muted)',
                marginTop: 2,
                flexWrap: 'wrap',
              }}
            >
              <span>{formatClientType(client.type)}</span>
              {client.billingAddress.city && <span>· {client.billingAddress.city}</span>}
              {client.phone && <span>· {client.phone}</span>}
            </div>
          </div>
        </div>

        <div className="vet-profile-actions-bar no-print">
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
            onClick={() => openEditDrawer('general')}
          >
            <span className="vet-profile-quick-icon">
              <Pencil size={17} />
            </span>
            <span>Upravit</span>
          </button>
          <button
            type="button"
            className="vet-profile-quick-btn"
            onClick={() => onCreatePatientForClient(client.id)}
          >
            <span className="vet-profile-quick-icon">
              <PawPrint size={17} />
            </span>
            <span>Nový pacient</span>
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

      {/* Full-width UnderlineTabs Row (no crowding) */}
      <div className="vet-profile-tabs-row">
        <UnderlineTabs
          activeId={activeTab}
          onChange={setActiveTab}
          tabs={[
            { id: 'overview', label: 'Přehled' },
            { id: 'patients', label: 'Pacienti', count: ownerPatients.length },
            { id: 'billing', label: 'Faktury a útraty', count: docs.length },
            { id: 'history', label: 'Historie', count: timelineItems.length },
            { id: 'notes', label: 'Poznámky' },
          ]}
        />
      </div>

      {/* TAB 1: Overview — Customizable 4-Column Quarter Bento Board */}
      {activeTab === 'overview' && (() => {
        const todayIso = new Date().toISOString().slice(0, 10);
        const upcomingClientEvents = clientEvents
          .filter((e) => e.status !== 'cancelled' && e.startAt.slice(0, 10) >= todayIso)
          .sort((a, b) => a.startAt.localeCompare(b.startAt));
        const pendingRequests = visitRequests.filter((r) => r.status === 'pending');

        const patientSummaries = ownerPatients.map((p) => {
          const pVisits = visits
            .filter((v) => v.patientId === p.id)
            .sort((a, b) => b.visitDate.localeCompare(a.visitDate));
          const lastVisit = pVisits[0];
          const openVisit = pVisits.find((v) => v.status === 'open');
          const pUpcomingEvents = upcomingClientEvents.filter(
            (e) => e.patientId === p.id
          );
          const nextReviewRx = pVisits
            .flatMap((v) => v.prescriptions ?? [])
            .filter((rx) => rx.nextReviewDate && rx.nextReviewDate.slice(0, 10) >= todayIso)
            .sort((a, b) => (a.nextReviewDate ?? '').localeCompare(b.nextReviewDate ?? ''))[0];
          const pPendingReqs = pendingRequests.filter(
            (r) => r.patientId === p.id || !r.patientId
          );
          const hasHighAlert = p.clinicalAlerts.some((a) => a.severity === 'high');
          const hasAlerts = p.clinicalAlerts.length > 0;

          let healthLabel = 'Zdravý';
          let healthTone: 'success' | 'warning' | 'danger' = 'success';
          if (openVisit || pPendingReqs.some((r) => r.priority === 'acute') || hasHighAlert) {
            healthLabel = 'V léčbě';
            healthTone = hasHighAlert ? 'danger' : 'warning';
          } else if (hasAlerts) {
            healthLabel = 'Upozornění';
            healthTone = 'warning';
          }

          return {
            patient: p,
            lastVisit,
            nextEvent: pUpcomingEvents[0],
            nextReviewDate: nextReviewRx?.nextReviewDate,
            nextReviewMed: nextReviewRx?.medicineName,
            pendingReq: pPendingReqs[0],
            healthLabel,
            healthTone,
          };
        });

        const healthyCount = patientSummaries.filter((s) => s.healthTone === 'success').length;
        const attentionCount = patientSummaries.length - healthyCount;
        const sortedVisits = [...visits].sort((a, b) => b.visitDate.localeCompare(a.visitDate));
        const openVisitCount = visits.filter((v) => v.status === 'open').length;

        const overviewBlocks: ProfileBlockDef[] = [
          {
            id: 'billing',
            title: 'Útraty a fakturace',
            defaultWidth: 'q4',
            removable: false,
            headerAction: (
              <Button
                type="button"
                variant="tertiary"
                size="sm"
                onClick={() => setActiveTab('billing')}
              >
                Přehled dokladů
              </Button>
            ),
            content: (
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
                    K úhradě ({financialSummary.pendingCount})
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
            ),
          },
          {
            id: 'kpi_health',
            title: 'Zdravotní přehled',
            badge: 'KPI',
            description: 'Poměr zdravých pacientů, léčených případů a žádostí majitele.',
            defaultWidth: 'q1',
            defaultHidden: true,
            removable: true,
            content: (
              <div>
                <div className="vet-bento-kpi-value tabular-nums">
                  {ownerPatients.length === 0
                    ? '0 pacientů'
                    : `${healthyCount} / ${ownerPatients.length} zdravých`}
                </div>
                <div className="vet-bento-kpi-sub">
                  {attentionCount > 0
                    ? `${attentionCount} pacient v léčbě nebo s upozorněním`
                    : 'Všichni pacienti jsou bez akutních potíží.'}
                </div>
                {pendingRequests.length > 0 && (
                  <div style={{ marginTop: 8 }}>
                    <Badge tone="warning">
                      Žádosti majitele: {pendingRequests.length}
                    </Badge>
                  </div>
                )}
              </div>
            ),
          },
          {
            id: 'kpi_visits',
            title: 'Počet návštěv',
            badge: 'KPI',
            description: 'Celkový počet ošetření a datum poslední návštěvy.',
            defaultWidth: 'q1',
            defaultHidden: true,
            removable: true,
            content: (
              <div>
                <div className="vet-bento-kpi-value tabular-nums">{visits.length}</div>
                <div className="vet-bento-kpi-sub">
                  {sortedVisits[0]
                    ? `Poslední: ${formatDateCz(sortedVisits[0].visitDate)}${
                        openVisitCount > 0 ? ` · ${openVisitCount} otevřené` : ''
                      }`
                    : 'Zatím bez evidované návštěvy'}
                </div>
              </div>
            ),
          },
          {
            id: 'kpi_upcoming',
            title: 'Nadcházející termíny',
            badge: 'KPI',
            description: 'Naplánované výjezdy, kontroly a vakcinace.',
            defaultWidth: 'q1',
            defaultHidden: true,
            removable: true,
            content: (
              <div>
                <div className="vet-bento-kpi-value tabular-nums">
                  {upcomingClientEvents.length}
                </div>
                <div className="vet-bento-kpi-sub">
                  {upcomingClientEvents[0]
                    ? `${formatDateCz(upcomingClientEvents[0].startAt)} · ${applyCzechTypography(
                        upcomingClientEvents[0].title
                      )}`
                    : 'Žádné naplánované budoucí události.'}
                </div>
              </div>
            ),
          },
          {
            id: 'kpi_payment',
            title: 'Platební bilance',
            badge: 'KPI',
            description: 'Částka k úhradě a případné doklady po splatnosti.',
            defaultWidth: 'q1',
            defaultHidden: true,
            removable: true,
            content: (
              <div>
                <div
                  className="vet-bento-kpi-value tabular-nums"
                  style={{
                    color:
                      financialSummary.overdueTotal > 0
                        ? 'var(--vet-danger)'
                        : financialSummary.pendingTotal > 0
                          ? '#b45309'
                          : 'var(--vet-forest)',
                  }}
                >
                  {formatCzk(financialSummary.pendingTotal + financialSummary.overdueTotal)}
                </div>
                <div className="vet-bento-kpi-sub">
                  {financialSummary.overdueCount > 0
                    ? `${financialSummary.overdueCount} po splatnosti`
                    : financialSummary.pendingCount > 0
                      ? `${financialSummary.pendingCount} čeká na úhradu`
                      : 'Všechny doklady jsou uhrazeny.'}
                </div>
              </div>
            ),
          },
          {
            id: 'kpi_field_gps',
            title: 'Výjezd a brána',
            badge: 'KPI',
            description: 'Místo výjezdu, GPS souřadnice a příjezdové instrukce.',
            defaultWidth: 'q1',
            defaultHidden: true,
            removable: true,
            content: (
              <div>
                <div className="vet-bento-kpi-value" style={{ fontSize: 18, lineHeight: '24px' }}>
                  {client.fieldAddress?.city || client.billingAddress.city || 'Neuvedeno'}
                </div>
                <div className="vet-bento-kpi-sub">
                  {client.arrivalNote
                    ? applyCzechTypography(client.arrivalNote)
                    : client.gpsLat !== undefined && client.gpsLng !== undefined
                      ? `GPS: ${client.gpsLat.toFixed(4)}, ${client.gpsLng.toFixed(4)}`
                      : 'Bez specifických pokynů k příjezdu.'}
                </div>
              </div>
            ),
          },
          {
            id: 'about',
            title: 'O klientovi',
            defaultWidth: 'q2',
            headerAction: (
              <Button
                type="button"
                variant="tertiary"
                size="sm"
                onClick={() => openEditDrawer('general')}
              >
                Upravit
              </Button>
            ),
            content: (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                {/* Accordion 1: Kontaktní údaje */}
                <div>
                  <button
                    type="button"
                    onClick={() => setContactGroupOpen((v) => !v)}
                    style={{
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '4px 0 8px',
                      border: 'none',
                      borderBottom: '1px solid var(--vet-border-subtle)',
                      background: 'transparent',
                      color: 'var(--vet-text)',
                      fontFamily: 'inherit',
                      fontSize: 13.5,
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    <span>Kontaktní údaje</span>
                    {contactGroupOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                  </button>
                  {contactGroupOpen && (
                    <div className="vet-attr-list" style={{ marginTop: 12 }}>
                      <div className="vet-attr-row">
                        <span className="vet-attr-label">Typ klienta</span>
                        <span className="vet-attr-value">{formatClientType(client.type)}</span>
                      </div>
                      <div className="vet-attr-row">
                        <span className="vet-attr-label">Telefon</span>
                        <span className="vet-attr-value">
                          {client.phone ? (
                            <a
                              href={`tel:${client.phone}`}
                              style={{ color: 'var(--vet-iris)', textDecoration: 'none' }}
                            >
                              {client.phone}
                            </a>
                          ) : (
                            '—'
                          )}
                        </span>
                      </div>
                      {client.phoneSecondary && (
                        <div className="vet-attr-row">
                          <span className="vet-attr-label">Další telefon</span>
                          <span className="vet-attr-value">
                            <a
                              href={`tel:${client.phoneSecondary}`}
                              style={{ color: 'var(--vet-text)', textDecoration: 'none' }}
                            >
                              {client.phoneSecondary}
                            </a>
                          </span>
                        </div>
                      )}
                      <div className="vet-attr-row">
                        <span className="vet-attr-label">E-mail</span>
                        <span className="vet-attr-value">
                          {client.email ? (
                            <a
                              href={`mailto:${client.email}`}
                              style={{ color: 'var(--vet-iris)', textDecoration: 'none' }}
                            >
                              {client.email}
                            </a>
                          ) : (
                            'Neuveden'
                          )}
                        </span>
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
                              href={
                                client.website.startsWith('http')
                                  ? client.website
                                  : `https://${client.website}`
                              }
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{ color: 'var(--vet-iris)', textDecoration: 'none' }}
                            >
                              {client.website}
                            </a>
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Accordion 2: Adresy a příjezd */}
                <div>
                  <button
                    type="button"
                    onClick={() => setAddressGroupOpen((v) => !v)}
                    style={{
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '4px 0 8px',
                      border: 'none',
                      borderBottom: '1px solid var(--vet-border-subtle)',
                      background: 'transparent',
                      color: 'var(--vet-text)',
                      fontFamily: 'inherit',
                      fontSize: 13.5,
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    <span>Adresy a příjezd</span>
                    {addressGroupOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                  </button>
                  {addressGroupOpen && (
                    <div className="vet-attr-list" style={{ marginTop: 12 }}>
                      <div className="vet-attr-row">
                        <span className="vet-attr-label">Fakturační adresa</span>
                        <span className="vet-attr-value">
                          {[
                            client.billingAddress.street,
                            [client.billingAddress.zip, client.billingAddress.city]
                              .filter(Boolean)
                              .join(' '),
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
                              [client.fieldAddress.zip, client.fieldAddress.city]
                                .filter(Boolean)
                                .join(' '),
                            ]
                              .filter(Boolean)
                              .join(', ')}
                          </span>
                        </div>
                      )}
                      {client.arrivalNote && (
                        <div
                          style={{
                            padding: '10px 12px',
                            borderRadius: 10,
                            background: '#fffbeb',
                            border: '1px solid #fde68a',
                            fontSize: 13.5,
                            color: '#78350f',
                            lineHeight: 1.45,
                          }}
                        >
                          <div
                            style={{
                              fontSize: 11,
                              fontWeight: 700,
                              letterSpacing: '0.04em',
                              textTransform: 'uppercase',
                              marginBottom: 2,
                            }}
                          >
                            Příjezd a brána
                          </div>
                          {applyCzechTypography(client.arrivalNote)}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Accordion 3: Fakturační a firemní údaje */}
                <div>
                  <button
                    type="button"
                    onClick={() => setBillingGroupOpen((v) => !v)}
                    style={{
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '4px 0 8px',
                      border: 'none',
                      borderBottom: '1px solid var(--vet-border-subtle)',
                      background: 'transparent',
                      color: 'var(--vet-text)',
                      fontFamily: 'inherit',
                      fontSize: 13.5,
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    <span>Fakturační a firemní údaje</span>
                    {billingGroupOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                  </button>
                  {billingGroupOpen && (
                    <div className="vet-attr-list" style={{ marginTop: 12 }}>
                      <div className="vet-attr-row">
                        <span className="vet-attr-label">IČO / DIČ</span>
                        <span className="vet-attr-value tabular-nums">
                          {client.ico ?? '—'}
                          {client.dic ? ` · ${client.dic}` : ''}
                        </span>
                      </div>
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
                      {paymentMethodLabel(client.preferredPaymentMethod) && (
                        <div className="vet-attr-row">
                          <span className="vet-attr-label">Preferovaná platba</span>
                          <span className="vet-attr-value">
                            {paymentMethodLabel(client.preferredPaymentMethod)}
                          </span>
                        </div>
                      )}
                      <div className="vet-attr-row">
                        <span className="vet-attr-label">Splatnost faktur</span>
                        <span className="vet-attr-value tabular-nums">
                          {client.dueDays !== undefined ? `${client.dueDays} dnů` : '14 dnů'}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ),
          },
          {
            id: 'patients',
            title: `Pacienti klienta (${ownerPatients.length})`,
            defaultWidth: 'q2',
            removable: false,
            headerAction: (
              <button
                type="button"
                className="vet-rt-tool-btn"
                title="Přidat pacienta tomuto klientovi"
                onClick={() => onCreatePatientForClient(client.id)}
              >
                <Plus size={15} />
              </button>
            ),
            content:
              ownerPatients.length === 0 ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>
                    Tento klient zatím nemá evidovaného žádného pacienta.
                  </div>
                  <div>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => onCreatePatientForClient(client.id)}
                    >
                      + Přidat pacienta
                    </Button>
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {patientSummaries.map(
                    ({
                      patient: p,
                      lastVisit,
                      nextEvent,
                      nextReviewDate,
                      nextReviewMed,
                      pendingReq,
                      healthLabel,
                      healthTone,
                    }) => (
                      <button
                        key={p.id}
                        type="button"
                        className="vet-assoc-item"
                        onClick={() => onOpenPatient(p)}
                        style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%' }}>
                          <div className="vet-species-icon-badge-sm" title={p.speciesName}>
                            <SpeciesIcon patient={p} size={18} />
                          </div>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: 6,
                                flexWrap: 'wrap',
                              }}
                            >
                              <strong style={{ fontSize: 14.5, color: 'var(--vet-iris)' }}>
                                {p.name}
                              </strong>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                <Badge tone={healthTone}>{healthLabel}</Badge>
                                {p.isFoodProducing && <Badge tone="warning">Potravinový</Badge>}
                              </div>
                            </div>
                            <div style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>
                              {p.speciesName}
                              {p.breed ? ` · ${p.breed}` : ''} ·{' '}
                              <span className="tabular-nums">{p.uid}</span>
                            </div>
                          </div>
                        </div>

                        {(nextEvent || nextReviewDate || pendingReq || lastVisit?.diagnosisText) && (
                          <div
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              gap: 3,
                              paddingLeft: 40,
                              fontSize: 12.5,
                              color: 'var(--vet-text-muted)',
                              textAlign: 'left',
                            }}
                          >
                            {nextEvent ? (
                              <span style={{ color: '#4338ca', fontWeight: 500 }}>
                                Další termín: {formatDateCz(nextEvent.startAt)} ·{' '}
                                {applyCzechTypography(nextEvent.title)}
                              </span>
                            ) : nextReviewDate ? (
                              <span style={{ color: '#4338ca', fontWeight: 500 }}>
                                Plánovaná kontrola: {formatDateCz(nextReviewDate)}
                                {nextReviewMed ? ` (${nextReviewMed})` : ''}
                              </span>
                            ) : null}

                            {pendingReq && (
                              <span style={{ color: '#b45309', fontWeight: 500 }}>
                                Žádost majitele ({formatDateCz(pendingReq.preferredDate)}):{' '}
                                {applyCzechTypography(pendingReq.reason)}
                              </span>
                            )}

                            {lastVisit?.diagnosisText && (
                              <span>
                                Poslední návštěva ({formatDateCz(lastVisit.visitDate)}):{' '}
                                {applyCzechTypography(lastVisit.diagnosisText)}
                              </span>
                            )}
                          </div>
                        )}
                      </button>
                    )
                  )}
                </div>
              ),
          },
          {
            id: 'history',
            title: 'Nedávná historie',
            defaultWidth: 'q2',
            headerAction: (
              <Button
                type="button"
                variant="tertiary"
                size="sm"
                onClick={() => setActiveTab('history')}
              >
                Zobrazit vše ({timelineItems.length})
              </Button>
            ),
            content: (
              <>
                <div className="vet-filter-pills" style={{ marginBottom: 14 }}>
                  {(
                    [
                      ['all', 'Vše'],
                      ['visit', 'Návštěvy'],
                      ['billing', 'Faktury'],
                      ['calendar', 'Kalendář'],
                    ] as const
                  ).map(([k, label]) => (
                    <button
                      key={k}
                      type="button"
                      className={`vet-filter-pill ${
                        overviewTimelineFilter === k ? 'vet-filter-pill-active' : ''
                      }`}
                      onClick={() => setOverviewTimelineFilter(k)}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {loadingRelated ? (
                  <div style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>
                    Načítám historii…
                  </div>
                ) : overviewTimeline.length === 0 ? (
                  <div style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>
                    Žádné záznamy neodpovídají vybranému filtru.
                  </div>
                ) : (
                  <div className="vet-timeline">
                    {overviewTimeline.slice(0, 6).map((item) => (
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
              </>
            ),
          },
          {
            id: 'notes',
            title: 'Poznámka ke klientovi',
            defaultWidth: 'q2',
            headerAction: (
              <Button
                type="button"
                variant="tertiary"
                size="sm"
                onClick={() => setActiveTab('notes')}
              >
                Otevřít plný editor
              </Button>
            ),
            content: (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <Textarea
                  rows={3}
                  value={quickNoteDraft}
                  onChange={(e) => {
                    setQuickNoteDraft(e.target.value);
                    if (noteStatus) setNoteStatus(null);
                  }}
                  placeholder="Rychlá poznámka ke klientovi, dohodám nebo fakturaci…"
                />
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    flexWrap: 'wrap',
                  }}
                >
                  <span style={{ fontSize: 13, color: 'var(--vet-forest)', fontWeight: 600 }}>
                    {noteStatus ?? ''}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant={quickNoteDirty ? 'primary' : 'secondary'}
                    disabled={savingNotes || !quickNoteDirty}
                    onClick={saveQuickNote}
                  >
                    {savingNotes ? 'Ukládám…' : 'Uložit poznámku'}
                  </Button>
                </div>
              </div>
            ),
          },
          {
            id: 'contacts',
            title: `Kontaktní osoby (${client.contactPersons?.length ?? 0})`,
            defaultWidth: 'q2',
            headerAction: (
              <button
                type="button"
                className="vet-rt-tool-btn"
                title="Přidat kontaktní osobu"
                aria-label="Přidat kontaktní osobu"
                onClick={() => openContactDrawer(null)}
              >
                <Plus size={15} />
              </button>
            ),
            content:
              !client.contactPersons || client.contactPersons.length === 0 ? (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    fontSize: 13.5,
                    color: 'var(--vet-text-muted)',
                  }}
                >
                  <span>Žádné další kontaktní osoby.</span>
                  <Button
                    type="button"
                    variant="tertiary"
                    size="sm"
                    onClick={() => openContactDrawer(null)}
                  >
                    + Přidat
                  </Button>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {client.contactPersons.map((cp) => {
                    const cPhones = resolveContactPhones(cp);
                    const cEmails = resolveContactEmails(cp);
                    const cChannels = cp.channels ?? [];
                    const roleOrg = [cp.role, cp.organization].filter(Boolean).join(' · ');

                    return (
                      <div
                        key={cp.id}
                        style={{
                          padding: 12,
                          borderRadius: 10,
                          border: '1px solid var(--vet-border-subtle)',
                          background: '#fafafa',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 5,
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <strong style={{ fontSize: 14.5 }}>
                              {[cp.titlePrefix, cp.fullName].filter(Boolean).join(' ')}
                            </strong>
                            {cp.nickname && (
                              <span style={{ fontSize: 13, color: 'var(--vet-text-muted)' }}>
                                ({cp.nickname})
                              </span>
                            )}
                            {cp.isPrimary && <Badge tone="info">Hlavní</Badge>}
                          </div>
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <button
                              type="button"
                              className="vet-rt-tool-btn"
                              title={`Upravit ${cp.fullName}`}
                              aria-label={`Upravit kontaktní osobu ${cp.fullName}`}
                              onClick={() => openContactDrawer(cp)}
                            >
                              <Pencil size={13} />
                            </button>
                            <button
                              type="button"
                              className="vet-rt-tool-btn"
                              title={`Odebrat ${cp.fullName}`}
                              aria-label={`Odebrat kontaktní osobu ${cp.fullName}`}
                              onClick={() => void handleDeleteContact(cp.id)}
                              style={{ color: '#cf1a3b' }}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>

                        {roleOrg && (
                          <div style={{ fontSize: 13, color: 'var(--vet-text-muted)', fontWeight: 500 }}>
                            {roleOrg}
                          </div>
                        )}

                        {cPhones.map((ph) => (
                          <div
                            key={ph.id}
                            style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13.5, flexWrap: 'wrap' }}
                          >
                            <span style={{ fontSize: 12, color: 'var(--vet-text-muted)' }}>
                              {ph.label}:
                            </span>
                            <a
                              href={`tel:${ph.value}`}
                              style={{ color: 'var(--vet-iris)', textDecoration: 'none', fontWeight: 500 }}
                            >
                              {ph.value}
                            </a>
                          </div>
                        ))}

                        {cEmails.map((em) => (
                          <div
                            key={em.id}
                            style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, flexWrap: 'wrap' }}
                          >
                            <span style={{ fontSize: 12, color: 'var(--vet-text-muted)' }}>
                              {em.label}:
                            </span>
                            <a
                              href={`mailto:${em.value}`}
                              style={{ color: 'var(--vet-iris)', textDecoration: 'none' }}
                            >
                              {em.value}
                            </a>
                          </div>
                        ))}

                        {cChannels.length > 0 && (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 2 }}>
                            {cChannels.map((ch) => {
                              const href = formatContactChannelHref(ch);
                              const label = SOCIAL_PLATFORM_LABELS[ch.platform] ?? ch.platform;
                              return href ? (
                                <a
                                  key={ch.id}
                                  href={href}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 4,
                                    padding: '2px 9px',
                                    borderRadius: 999,
                                    background: 'var(--vet-iris-soft)',
                                    color: 'var(--vet-iris)',
                                    fontSize: 12,
                                    fontWeight: 600,
                                    textDecoration: 'none',
                                  }}
                                >
                                  {label}: {ch.value}
                                </a>
                              ) : (
                                <span
                                  key={ch.id}
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    padding: '2px 9px',
                                    borderRadius: 999,
                                    background: '#f0f1f4',
                                    color: 'var(--vet-text)',
                                    fontSize: 12,
                                    fontWeight: 500,
                                  }}
                                >
                                  {label}: {ch.value}
                                </span>
                              );
                            })}
                          </div>
                        )}

                        {(cp.address || cp.birthday) && (
                          <div style={{ fontSize: 12.5, color: 'var(--vet-text-muted)', marginTop: 2 }}>
                            {[
                              cp.address,
                              cp.birthday ? `Nar.: ${formatDateCz(cp.birthday)}` : undefined,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </div>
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
                    );
                  })}
                </div>
              ),
          },
          ...(unpaidDocs.length > 0
            ? [
                {
                  id: 'unpaid',
                  title: `Otevřené doklady (${unpaidDocs.length})`,
                  defaultWidth: 'q2' as const,
                  content: (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      {unpaidDocs.map((d) => (
                        <div
                          key={d.id}
                          style={{
                            padding: 12,
                            borderRadius: 10,
                            border: '1px solid var(--vet-border)',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 6,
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
                            <strong
                              className="tabular-nums"
                              style={{ fontSize: 14, whiteSpace: 'nowrap' }}
                            >
                              {d.docNumber}
                            </strong>
                            <strong
                              className="tabular-nums"
                              style={{ fontSize: 14, whiteSpace: 'nowrap' }}
                            >
                              {formatCzk(d.totalGross)}
                            </strong>
                          </div>
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              gap: 8,
                              flexWrap: 'wrap',
                            }}
                          >
                            <Badge tone={d.paymentStatus === 'overdue' ? 'danger' : 'warning'}>
                              {d.paymentStatus === 'overdue' ? 'Po splatnosti' : 'Čeká na úhradu'}
                            </Badge>
                            <span style={{ fontSize: 12, color: 'var(--vet-text-muted)' }}>
                              VS {d.variableSymbol}
                              {d.dueDate ? ` · ${formatDateCz(d.dueDate)}` : ''}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  ),
                },
              ]
            : []),
        ];

        return (
          <ProfileBlockBoard
            storageKey="vet360:layout:client-overview"
            blocks={overviewBlocks}
          />
        );
      })()}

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

      {/* TAB 3: Patients of this Client */}
      {activeTab === 'patients' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Button
              type="button"
              size="sm"
              onClick={() => onCreatePatientForClient(client.id)}
            >
              + Přidat pacienta tomuto klientovi
            </Button>
          </div>
          <DataTable
            rows={ownerPatients}
            rowKey={(p) => p.id}
            onRowClick={onOpenPatient}
            paginated
            emptyText="Klient zatím nemá evidovaného žádného pacienta."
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
              placeholder="Hledat podle pacienta, diagnózy nebo dokladu…"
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
        initialFocus={editDrawerFocus}
        onSaved={(updated) => {
          onUpdated(updated);
          setQuickNoteDraft(htmlToPlainText(updated.notes));
          setNotesDraft(updated.notes ?? '');
        }}
      />
      <ContactPersonDrawer
        open={contactDrawerOpen}
        onClose={() => setContactDrawerOpen(false)}
        client={client}
        initialContact={editingContact}
        api={api}
        onSaved={(updated) => {
          onUpdated(updated);
        }}
      />
    </div>
  );
};
