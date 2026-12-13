import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BellRing,
  Camera,
  FileText,
  Pencil,
  Plus,
  Printer,
  Search,
  Stethoscope,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import {
  applyCzechTypography,
  CATEGORY_LABELS,
  type CalendarEvent,
  type Client,
  type ClinicalAlert,
  type Patient,
  type PatientCustomTab,
} from '@vet360/shared-domain';
import {
  Badge,
  Button,
  Card,
  createApiClient,
  Field,
  formatCalendarLayer,
  formatCalendarStatus,
  formatDateCz,
  formatExternalIdType,
  formatVisitStatus,
  Input,
  PatientPhotoGallery,
  PatientQrCard,
  ProfileBlockBoard,
  RichTextSlashEditor,
  Select,
  UnderlineTabs,
  type PatientPhotoItem,
  type ProfileBlockDef,
} from '@vet360/ui';

import {
  openClinicalReportPrintWindow,
  openFoodAnimalTreatmentPrintWindow,
} from '@vet360/module-m01';
import {
  PatientWeightDosageCard,
  type PatientWeightEntry,
} from './PatientWeightDosageCard.js';

export interface PatientVisitRecord {
  id: string;
  visitNumber: string;
  patientId: string;
  clientId: string;
  visitDate: string;
  status: string;
  isSurgery: boolean;
  anesthesiaNote?: string;
  anamnesis: string;
  clinicalFindings: string;
  diagnosisText: string;
  therapySummary: string;
  clientInstructions: string;
  privateNotes?: string;
  prescriptions: Array<{
    id: string;
    medicineName: string;
    dosage: string;
    frequency: string;
    duration: string;
    nextReviewDate?: string;
  }>;
}

interface TimelineEntry {
  id: string;
  kind: 'visit' | 'medication' | 'calendar';
  dateIso: string;
  title: string;
  subtitle: string;
  badgeText: string;
  badgeTone: 'success' | 'info' | 'warning';
  visit?: PatientVisitRecord;
  event?: CalendarEvent;
}

export const PatientProfilePage: React.FC<{
  patient: Patient;
  owner?: Client;
  calendarEvents: CalendarEvent[];
  m01Enabled: boolean;
  api: ReturnType<typeof createApiClient>;
  onBack: () => void;
  onUpdated: (patient: Patient) => void;
  onOpenClient: (client: Client) => void;
  onStartVisit: () => void;
}> = ({
  patient,
  owner,
  calendarEvents,
  m01Enabled,
  api,
  onBack,
  onUpdated,
  onOpenClient,
  onStartVisit,
}) => {
  const [activeTab, setActiveTab] = useState<string>('overview');

  const [notesDraft, setNotesDraft] = useState(patient.husbandryNotes ?? '');
  const [savingNote, setSavingNote] = useState(false);
  const [noteStatus, setNoteStatus] = useState<string | null>(null);

  const [customTabsDraft, setCustomTabsDraft] = useState<PatientCustomTab[]>(
    patient.customTabs ?? []
  );
  const [creatingTab, setCreatingTab] = useState(false);
  const [newTabTitle, setNewTabTitle] = useState('');
  const [renamingTabId, setRenamingTabId] = useState<string | null>(null);
  const [savingCustomTab, setSavingCustomTab] = useState(false);
  const [customTabStatus, setCustomTabStatus] = useState<string | null>(null);

  const [addingAlert, setAddingAlert] = useState(false);
  const [alertLabel, setAlertLabel] = useState('Povaha / upozornění');
  const [alertDetail, setAlertDetail] = useState('');
  const [alertSeverity, setAlertSeverity] = useState<'high' | 'medium'>('medium');
  const [savingAlert, setSavingAlert] = useState(false);

  const [visits, setVisits] = useState<PatientVisitRecord[]>([]);
  const [loadingVisits, setLoadingVisits] = useState(false);
  const [photos, setPhotos] = useState<PatientPhotoItem[]>([]);
  const [loadingPhotos, setLoadingPhotos] = useState(false);
  const [weights, setWeights] = useState<PatientWeightEntry[]>([]);
  const [loadingWeights, setLoadingWeights] = useState(false);
  const [expandedVisitIds, setExpandedVisitIds] = useState<Set<string>>(() => new Set());

  const [historyFilter, setHistoryFilter] = useState<'all' | 'visit' | 'medication' | 'calendar'>(
    'all'
  );
  const [historySearch, setHistorySearch] = useState('');
  const [historyPeriod, setHistoryPeriod] = useState<'all' | '30d' | '365d'>('all');

  useEffect(() => {
    setActiveTab('overview');
    setNotesDraft(patient.husbandryNotes ?? '');
    setNoteStatus(null);
    setCustomTabsDraft(patient.customTabs ?? []);
    setCreatingTab(false);
    setNewTabTitle('');
    setRenamingTabId(null);
    setCustomTabStatus(null);
    setAddingAlert(false);
    setAlertDetail('');
    setExpandedVisitIds(new Set());

    if (!m01Enabled) {
      setVisits([]);
      setPhotos([]);
      setWeights([]);
      return;
    }

    let cancelled = false;
    setLoadingVisits(true);
    setLoadingPhotos(true);
    setLoadingWeights(true);
    Promise.all([
      api
        .get<{ visits: PatientVisitRecord[] }>(
          `/api/v1/m01/visits?patientId=${encodeURIComponent(patient.id)}`
        )
        .then((res) => res.visits ?? [])
        .catch(() => []),
      api
        .get<{ photos: PatientPhotoItem[] }>(
          `/api/v1/m01/patients/${encodeURIComponent(patient.id)}/photos`
        )
        .then((res) => res.photos ?? [])
        .catch(() => []),
      api
        .get<{ weights: PatientWeightEntry[] }>(
          `/api/v1/m01/patients/${encodeURIComponent(patient.id)}/weights`
        )
        .then((res) => res.weights ?? [])
        .catch(() => []),
    ])
      .then(([loadedVisits, loadedPhotos, loadedWeights]) => {
        if (cancelled) return;
        setVisits(loadedVisits);
        setPhotos(loadedPhotos);
        setWeights(loadedWeights);
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingVisits(false);
          setLoadingPhotos(false);
          setLoadingWeights(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [api, m01Enabled, patient.id]);

  const patientEvents = useMemo(
    () =>
      calendarEvents
        .filter((e) => e.patientId === patient.id)
        .sort((a, b) => b.startAt.localeCompare(a.startAt)),
    [calendarEvents, patient.id]
  );

  const prescriptionCount = useMemo(
    () => visits.reduce((acc, v) => acc + v.prescriptions.length, 0),
    [visits]
  );

  const timelineItems = useMemo<TimelineEntry[]>(() => {
    const out: TimelineEntry[] = [];
    for (const v of visits) {
      out.push({
        id: `visit-${v.id}`,
        kind: 'visit',
        dateIso: v.visitDate,
        title: `${v.visitNumber} · ${v.diagnosisText || 'Klinické vyšetření'}`,
        subtitle: v.anamnesis || v.clinicalFindings || v.clientInstructions || 'Zápis návštěvy',
        badgeText: formatVisitStatus(v.status),
        badgeTone: v.status === 'completed' ? 'success' : 'info',
        visit: v,
      });
      for (const rx of v.prescriptions) {
        out.push({
          id: `rx-${rx.id}`,
          kind: 'medication',
          dateIso: v.visitDate,
          title: `Medikace: ${rx.medicineName}`,
          subtitle: `${rx.dosage} · ${rx.frequency} (${rx.duration})`,
          badgeText: v.visitNumber,
          badgeTone: 'warning',
          visit: v,
        });
      }
    }
    for (const ev of patientEvents) {
      out.push({
        id: `cal-${ev.id}`,
        kind: 'calendar',
        dateIso: ev.startAt,
        title: ev.title,
        subtitle: `${formatCalendarLayer(ev.layer)}${ev.description ? ` · ${ev.description}` : ''}`,
        badgeText: formatCalendarStatus(ev.status),
        badgeTone: ev.status === 'completed' ? 'success' : 'info',
        event: ev,
      });
    }
    out.sort((a, b) => b.dateIso.localeCompare(a.dateIso));
    return out;
  }, [patientEvents, visits]);

  const filteredTimeline = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    const nowMs = Date.now();
    return timelineItems.filter((item) => {
      if (historyFilter !== 'all' && item.kind !== historyFilter) return false;
      if (historyPeriod !== 'all') {
        const itemMs = Date.parse(item.dateIso);
        const days = historyPeriod === '30d' ? 30 : 365;
        if (!Number.isNaN(itemMs) && nowMs - itemMs > days * 86400_000) return false;
      }
      if (!q) return true;
      return `${item.title} ${item.subtitle}`.toLowerCase().includes(q);
    });
  }, [historyFilter, historyPeriod, historySearch, timelineItems]);

  const notesDirty = notesDraft.trim() !== (patient.husbandryNotes ?? '').trim();

  const customTabsDirty = useMemo(
    () => JSON.stringify(customTabsDraft) !== JSON.stringify(patient.customTabs ?? []),
    [customTabsDraft, patient.customTabs]
  );

  const activeCustomTab = useMemo(
    () => customTabsDraft.find((t) => t.id === activeTab),
    [activeTab, customTabsDraft]
  );

  const saveNotes = async () => {
    setSavingNote(true);
    setNoteStatus(null);
    try {
      const res = await api.patch<{ patient: Patient }>(`/api/v1/patients/${patient.id}`, {
        husbandryNotes: notesDraft,
      });
      onUpdated(res.patient);
      setNotesDraft(res.patient.husbandryNotes ?? '');
      setNoteStatus('Poznámky byly uloženy.');
    } finally {
      setSavingNote(false);
    }
  };

  const handleCreateCustomTab = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTabTitle.trim()) return;
    const now = new Date().toISOString();
    const title = newTabTitle.trim();
    const newTab: PatientCustomTab = {
      id: `tab-${Date.now()}`,
      title,
      createdAt: now,
      sections: [{ id: `sec-${Date.now()}`, title, contentHtml: '', updatedAt: now }],
    };
    const nextTabs = [...customTabsDraft, newTab];
    setSavingCustomTab(true);
    try {
      const res = await api.patch<{ patient: Patient }>(`/api/v1/patients/${patient.id}`, {
        customTabs: nextTabs,
      });
      onUpdated(res.patient);
      setCustomTabsDraft(res.patient.customTabs ?? nextTabs);
      setNewTabTitle('');
      setCreatingTab(false);
      setRenamingTabId(null);
      setActiveTab(newTab.id);
      setCustomTabStatus(null);
    } finally {
      setSavingCustomTab(false);
    }
  };

  const saveCustomTabs = async (overrideTabs?: PatientCustomTab[], feedback = 'Záložka uložena.') => {
    const payload = overrideTabs ?? customTabsDraft;
    setSavingCustomTab(true);
    setCustomTabStatus(null);
    try {
      const res = await api.patch<{ patient: Patient }>(`/api/v1/patients/${patient.id}`, {
        customTabs: payload,
      });
      onUpdated(res.patient);
      setCustomTabsDraft(res.patient.customTabs ?? payload);
      setRenamingTabId(null);
      setCustomTabStatus(feedback);
    } finally {
      setSavingCustomTab(false);
    }
  };

  const getSingleTabHtml = (tab: PatientCustomTab): string => {
    if (!tab.sections || tab.sections.length === 0) return '';
    if (tab.sections.length === 1) return tab.sections[0].contentHtml ?? '';
    return tab.sections
      .map((s) => (s.title ? `<h3>${s.title}</h3>${s.contentHtml ?? ''}` : s.contentHtml ?? ''))
      .join('');
  };

  const updateActiveTabTitle = (title: string) => {
    if (!activeCustomTab) return;
    setCustomTabsDraft((prev) =>
      prev.map((t) =>
        t.id === activeCustomTab.id
          ? {
              ...t,
              title,
              sections: t.sections.map((s, idx) => (idx === 0 ? { ...s, title } : s)),
            }
          : t
      )
    );
    setCustomTabStatus(null);
  };

  const updateSingleTabHtml = (html: string) => {
    if (!activeCustomTab) return;
    const now = new Date().toISOString();
    const firstId = activeCustomTab.sections[0]?.id ?? `sec-${Date.now()}`;
    setCustomTabsDraft((prev) =>
      prev.map((t) =>
        t.id === activeCustomTab.id
          ? { ...t, sections: [{ id: firstId, title: t.title, contentHtml: html, updatedAt: now }] }
          : t
      )
    );
    setCustomTabStatus(null);
  };

  const deleteCustomTab = async (tabId: string) => {
    const nextTabs = customTabsDraft.filter((t) => t.id !== tabId);
    setActiveTab('overview');
    setRenamingTabId(null);
    await saveCustomTabs(nextTabs, 'Záložka odstraněna.');
  };

  const handleAddAlert = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!alertDetail.trim()) return;
    setSavingAlert(true);
    try {
      const nextAlerts: ClinicalAlert[] = [
        ...patient.clinicalAlerts,
        {
          id: `al-${Date.now()}`,
          severity: alertSeverity,
          label: alertLabel.trim() || 'Upozornění',
          detail: alertDetail.trim(),
        },
      ];
      const res = await api.patch<{ patient: Patient }>(`/api/v1/patients/${patient.id}`, {
        clinicalAlerts: nextAlerts,
      });
      onUpdated(res.patient);
      setAlertDetail('');
      setAddingAlert(false);
    } finally {
      setSavingAlert(false);
    }
  };

  const handleUploadPhotos = async (
    items: Array<{ caption: string; dataUrl: string; visitId?: string }>
  ) => {
    for (const item of items) {
      const res = await api.post<{ photo: PatientPhotoItem }>(
        `/api/v1/m01/patients/${encodeURIComponent(patient.id)}/photos`,
        {
          caption: item.caption,
          dataUrl: item.dataUrl,
          visitId: item.visitId,
        }
      );
      setPhotos((prev) => [res.photo, ...prev]);
    }
  };

  const handleDeletePhoto = async (photoId: string) => {
    await api.del(`/api/v1/m01/photos/${encodeURIComponent(photoId)}`);
    setPhotos((prev) => prev.filter((p) => p.id !== photoId));
  };

  const handleAddWeight = async (weightKg: number, note?: string) => {
    const res = await api.post<{ weight: PatientWeightEntry }>(
      `/api/v1/m01/patients/${encodeURIComponent(patient.id)}/weights`,
      { weightKg, note }
    );
    setWeights((prev) => [...prev, res.weight]);
  };

  const handleDeleteWeight = async (weightId: string) => {
    await api.del(`/api/v1/m01/weights/${encodeURIComponent(weightId)}`);
    setWeights((prev) => prev.filter((w) => w.id !== weightId));
  };

  const toggleExpandedVisit = (id: string) => {
    setExpandedVisitIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const renderTimelineCard = (entry: TimelineEntry) => {
    const isExpanded = entry.visit ? expandedVisitIds.has(entry.visit.id) : false;
    return (
      <div key={entry.id} className="vet-timeline-item">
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
          <strong style={{ fontSize: 14.5 }}>{entry.title}</strong>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Badge tone={entry.badgeTone}>{entry.badgeText}</Badge>
            <span style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>
              {formatDateCz(entry.dateIso)}
            </span>
          </div>
        </div>
        <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>
          {applyCzechTypography(entry.subtitle)}
        </div>
        {entry.visit && entry.kind === 'visit' && (
          <div>
            <button
              type="button"
              className="vet-bulk-link"
              style={{ padding: '2px 0', fontSize: 13 }}
              onClick={() => toggleExpandedVisit(entry.visit!.id)}
            >
              {isExpanded ? 'Skrýt detail ↑' : 'Zobrazit detail ↓'}
            </button>
            {isExpanded && (
              <div
                style={{
                  marginTop: 8,
                  padding: 12,
                  borderRadius: 10,
                  border: '1px solid var(--vet-border)',
                  background: 'var(--vet-surface-muted)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                  fontSize: 13.5,
                }}
              >
                {entry.visit.clinicalFindings && (
                  <div>
                    <strong>Nález:</strong> {applyCzechTypography(entry.visit.clinicalFindings)}
                  </div>
                )}
                {entry.visit.prescriptions.length > 0 && (
                  <div>
                    <strong>Léčiva:</strong>{' '}
                    {entry.visit.prescriptions
                      .map((rx) => `${rx.medicineName} (${rx.dosage}, ${rx.frequency})`)
                      .join(' · ')}
                  </div>
                )}
                {entry.visit.clientInstructions && (
                  <div>
                    <strong>Pokyny majiteli:</strong>{' '}
                    {applyCzechTypography(entry.visit.clientInstructions)}
                  </div>
                )}
                {entry.visit.privateNotes && (
                  <div>
                    <strong>Interní poznámka:</strong>{' '}
                    {applyCzechTypography(entry.visit.privateNotes)}
                  </div>
                )}
                {(() => {
                  const visitPhotos = photos.filter((p) => p.visitId === entry.visit?.id);
                  if (visitPhotos.length === 0) return null;
                  return (
                    <div style={{ marginTop: 4 }}>
                      <strong>Fotodokumentace ({visitPhotos.length}):</strong>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
                        {visitPhotos.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => setActiveTab('photos')}
                            style={{
                              padding: 0,
                              border: '1px solid var(--vet-border)',
                              borderRadius: 10,
                              overflow: 'hidden',
                              width: 72,
                              height: 54,
                              background: '#ffffff',
                              cursor: 'pointer',
                            }}
                            title={p.caption}
                          >
                            <img
                              src={p.dataUrl}
                              alt={p.caption}
                              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                            />
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })()}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', paddingTop: 6 }}>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                  onClick={() => {
                    const ok = openClinicalReportPrintWindow({
                      patient,
                      owner,
                      visit: entry.visit!,
                    });
                    if (!ok) {
                      setNoteStatus('Povolte vyskakovací okna prohlížeče pro tisk A4 zprávy.');
                    }
                  }}
                >
                  <Printer size={13} /> Tisk A4 zprávy
                </Button>
                {patient.isFoodProducing && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      const ok = openFoodAnimalTreatmentPrintWindow({
                        patient,
                        owner,
                        visit: entry.visit!,
                      });
                      if (!ok) {
                        setNoteStatus('Povolte vyskakovací okna prohlížeče pro tisk záznamu SVS.');
                      }
                    }}
                    >
                      <Printer size={13} /> Záznam SVS ČR (vyhl. 344/2008)
                    </Button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div>
      {/* 2-Tier Brevo Contact Header */}
      <div className="vet-profile-header">
        <div className="vet-profile-identity">
          <button
            type="button"
            className="vet-profile-back-btn"
            onClick={onBack}
            title="Zpět na seznam pacientů"
            aria-label="Zpět na seznam pacientů"
          >
            <ArrowLeft size={20} />
          </button>
          <div style={{ minWidth: 0 }}>
            <h1 style={{ margin: 0, fontSize: 26, fontWeight: 700, letterSpacing: '-0.02em' }}>
              {patient.name}
            </h1>
            <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)', marginTop: 2 }}>
              {patient.speciesName}
              {patient.breed ? ` · ${patient.breed}` : ''} ·{' '}
              <span className="tabular-nums">{patient.uid}</span>
            </div>
          </div>
        </div>

        <div className="vet-profile-actions-bar no-print">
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
          {m01Enabled && (
            <button type="button" className="vet-profile-quick-btn" onClick={onStartVisit}>
              <span className="vet-profile-quick-icon">
                <Stethoscope size={17} />
              </span>
              <span>Návštěva</span>
            </button>
          )}
          {m01Enabled && (
            <button
              type="button"
              className="vet-profile-quick-btn"
              onClick={() => setActiveTab('photos')}
            >
              <span className="vet-profile-quick-icon">
                <Camera size={17} />
              </span>
              <span>Fotky</span>
            </button>
          )}
          <button
            type="button"
            className="vet-profile-quick-btn"
            onClick={() => {
              setActiveTab('overview');
              setAddingAlert(true);
            }}
          >
            <span className="vet-profile-quick-icon">
              <BellRing size={17} />
            </span>
            <span>Upozornění</span>
          </button>
          <button type="button" className="vet-profile-quick-btn" onClick={() => window.print()}>
            <span className="vet-profile-quick-icon">
              <Printer size={17} />
            </span>
            <span>QR tisk</span>
          </button>
          {owner && (
            <button
              type="button"
              className="vet-profile-quick-btn"
              onClick={() => onOpenClient(owner)}
            >
              <span className="vet-profile-quick-icon">
                <UserIcon size={17} />
              </span>
              <span>Majitel</span>
            </button>
          )}
        </div>
      </div>

      {/* Full-width UnderlineTabs Row */}
      <div className="vet-profile-tabs-row">
        <UnderlineTabs
          activeId={activeTab}
          onChange={(id) => {
            setActiveTab(id);
            setCustomTabStatus(null);
          }}
          tabs={[
            { id: 'overview', label: 'Přehled' },
            { id: 'history', label: 'Historie', count: timelineItems.length },
            ...(m01Enabled
              ? [{ id: 'photos', label: 'Fotodokumentace', count: photos.length }]
              : []),
            { id: 'notes', label: 'Poznámky' },
            ...customTabsDraft.map((t) => ({ id: t.id, label: t.title || 'Bez názvu' })),
          ]}
          trailing={
            <button
              type="button"
              className="vet-tab-add-btn"
              onClick={() => setCreatingTab(true)}
              title="Přidat vlastní záložku"
            >
              <Plus size={14} />
              <span>Přidat</span>
            </button>
          }
        />
      </div>

      {creatingTab && (
        <div style={{ marginBottom: 20 }}>
          <Card title="Nová vlastní záložka">
            <form
              onSubmit={handleCreateCustomTab}
              style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 460 }}
            >
              <Field label="Název záložky" required>
                <Input
                  value={newTabTitle}
                  onChange={(e) => setNewTabTitle(e.target.value)}
                  placeholder="Např. Dieta, Kopyta, Rehabilitace, Laboratoř…"
                  autoFocus
                  required
                />
              </Field>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <Button
                  type="button"
                  variant="tertiary"
                  size="sm"
                  onClick={() => {
                    setCreatingTab(false);
                    setNewTabTitle('');
                  }}
                >
                  Zrušit
                </Button>
                <Button type="submit" size="sm" disabled={savingCustomTab}>
                  {savingCustomTab ? 'Vytvářím…' : 'Vytvořit záložku'}
                </Button>
              </div>
            </form>
          </Card>
        </div>
      )}

      {/* TAB 1: Overview — Customizable 4-Column Quarter Bento Board */}
      {activeTab === 'overview' && (() => {
        const todayIso = new Date().toISOString().slice(0, 10);
        const activeOpenVisits = visits.filter((v) => v.status === 'open');
        const hasHighAlert = patient.clinicalAlerts.some((a) => a.severity === 'high');
        const hasAlert = patient.clinicalAlerts.length > 0;
        const nextScheduledEvent = [...patientEvents]
          .filter((e) => e.status !== 'cancelled' && e.startAt.slice(0, 10) >= todayIso)
          .sort((a, b) => a.startAt.localeCompare(b.startAt))[0];
        const nextRxReview = visits
          .flatMap((v) => v.prescriptions ?? [])
          .filter((rx) => rx.nextReviewDate && rx.nextReviewDate.slice(0, 10) >= todayIso)
          .sort((a, b) => (a.nextReviewDate ?? '').localeCompare(b.nextReviewDate ?? ''))[0];

        const patientOverviewBlocks: ProfileBlockDef[] = [
          {
            id: 'clinical_kpi',
            title: 'Klinický přehled',
            defaultWidth: 'q4',
            removable: false,
            content: (
              <div className="vet-kpi-strip">
                <div className="vet-kpi-cell">
                  <span className="vet-kpi-label">Návštěvy</span>
                  <span className="vet-kpi-value tabular-nums">{visits.length}</span>
                </div>
                <div className="vet-kpi-cell">
                  <span className="vet-kpi-label">Léčiva</span>
                  <span className="vet-kpi-value tabular-nums">{prescriptionCount}</span>
                </div>
                <div className="vet-kpi-cell">
                  <span className="vet-kpi-label">Termíny v kalendáři</span>
                  <span className="vet-kpi-value tabular-nums">{patientEvents.length}</span>
                </div>
                <div className="vet-kpi-cell">
                  <span className="vet-kpi-label">Poslední návštěva</span>
                  <span className="vet-kpi-value tabular-nums" style={{ fontSize: 15 }}>
                    {visits[0] ? formatDateCz(visits[0].visitDate) : '—'}
                  </span>
                </div>
              </div>
            ),
          },
          {
            id: 'kpi_status',
            title: 'Klinický stav',
            badge: 'KPI',
            description: 'Aktuální zdravotní režim, probíhající léčba a upozornění.',
            defaultWidth: 'q1',
            defaultHidden: true,
            removable: true,
            content: (
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                  <Badge
                    tone={
                      activeOpenVisits.length > 0 || hasHighAlert
                        ? 'warning'
                        : hasAlert
                          ? 'warning'
                          : 'success'
                    }
                  >
                    {activeOpenVisits.length > 0
                      ? 'V léčbě'
                      : hasAlert
                        ? `Upozornění (${patient.clinicalAlerts.length})`
                        : 'Zdravý'}
                  </Badge>
                </div>
                <div className="vet-bento-kpi-value">
                  {activeOpenVisits.length > 0
                    ? `${activeOpenVisits.length} otevř.`
                    : patient.clinicalAlerts.length > 0
                      ? `${patient.clinicalAlerts.length} rizika`
                      : 'Bez obtíží'}
                </div>
                <div className="vet-bento-kpi-sub">
                  {visits[0]?.diagnosisText
                    ? applyCzechTypography(visits[0].diagnosisText)
                    : 'Zatím bez zaznamenané diagnózy.'}
                </div>
              </div>
            ),
          },
          {
            id: 'kpi_next_check',
            title: 'Nejbližší kontrola',
            badge: 'KPI',
            description: 'Plánovaná kontrola v kalendáři nebo revize léčby.',
            defaultWidth: 'q1',
            defaultHidden: true,
            removable: true,
            content: (
              <div>
                <div className="vet-bento-kpi-value tabular-nums">
                  {nextScheduledEvent
                    ? formatDateCz(nextScheduledEvent.startAt)
                    : nextRxReview?.nextReviewDate
                      ? formatDateCz(nextRxReview.nextReviewDate)
                      : 'Neplánováno'}
                </div>
                <div className="vet-bento-kpi-sub">
                  {nextScheduledEvent
                    ? applyCzechTypography(nextScheduledEvent.title)
                    : nextRxReview
                      ? `Kontrola medikace: ${nextRxReview.medicineName}`
                      : 'Žádný nadcházející termín'}
                </div>
              </div>
            ),
          },
          {
            id: 'kpi_withdrawals',
            title: 'Ochranné lhůty',
            badge: 'KPI',
            description: 'Režim potravinového zvířete a předepsaná léčba.',
            defaultWidth: 'q1',
            defaultHidden: true,
            removable: true,
            content: (
              <div>
                <div className="vet-bento-kpi-value tabular-nums">
                  {!patient.isFoodProducing
                    ? 'Nepotravinový'
                    : prescriptionCount > 0
                      ? `${prescriptionCount} léčiv`
                      : 'Bez léčiv'}
                </div>
                <div className="vet-bento-kpi-sub">
                  {!patient.isFoodProducing
                    ? 'Ochranné lhůty se u tohoto druhu neevidují.'
                    : visits[0]?.therapySummary
                      ? applyCzechTypography(visits[0].therapySummary)
                      : 'Aktuálně bez vykázané medikace v návštěvách.'}
                </div>
              </div>
            ),
          },
          {
            id: 'alerts',
            title: 'Režim a upozornění',
            defaultWidth: 'q2',
            tone: patient.clinicalAlerts.length > 0 ? 'cream' : 'default',
            headerAction: (
              <button
                type="button"
                className="vet-rt-tool-btn"
                title="Přidat klinické upozornění"
                onClick={() => setAddingAlert((v) => !v)}
              >
                <Plus size={15} />
              </button>
            ),
            content: (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {patient.isFoodProducing ? (
                    <Badge tone="warning">Potravinový pacient</Badge>
                  ) : (
                    <Badge tone="success">Nepotravinové</Badge>
                  )}
                  <Badge tone="neutral">{CATEGORY_LABELS[patient.category]}</Badge>
                </div>

                {patient.clinicalAlerts.length > 0 ? (
                  patient.clinicalAlerts.map((a) => (
                    <div
                      key={a.id}
                      className={`vet-badge ${
                        a.severity === 'high' ? 'vet-badge-danger' : 'vet-badge-warning'
                      }`}
                      style={{ borderRadius: 10, padding: '8px 10px', whiteSpace: 'normal' }}
                    >
                      <strong>{a.label}:</strong> {a.detail}
                    </div>
                  ))
                ) : (
                  <div style={{ fontSize: 13, color: 'var(--vet-text-muted)' }}>
                    Bez zaznamenaných alergií či rizik.
                  </div>
                )}

                {addingAlert && (
                  <form
                    onSubmit={handleAddAlert}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 10,
                      paddingTop: 10,
                      borderTop: '1px solid var(--vet-border-subtle)',
                    }}
                  >
                    <Field label="Typ upozornění">
                      <Select value={alertLabel} onChange={(e) => setAlertLabel(e.target.value)}>
                        <option value="Povaha / upozornění">Povaha / upozornění</option>
                        <option value="Alergie">Alergie</option>
                        <option value="Chronické onemocnění">Chronické onemocnění</option>
                        <option value="Anestezie / medikace">Anestezie / medikace</option>
                      </Select>
                    </Field>
                    <Field label="Závažnost">
                      <Select
                        value={alertSeverity}
                        onChange={(e) => setAlertSeverity(e.target.value as 'high' | 'medium')}
                      >
                        <option value="medium">Střední</option>
                        <option value="high">Vysoká</option>
                      </Select>
                    </Field>
                    <Field label="Detail" required>
                      <Input
                        value={alertDetail}
                        onChange={(e) => setAlertDetail(e.target.value)}
                        placeholder="Např. Nutný náhubek"
                        required
                      />
                    </Field>
                    <Button type="submit" size="sm" disabled={savingAlert}>
                      {savingAlert ? 'Ukládám…' : 'Uložit upozornění'}
                    </Button>
                  </form>
                )}
              </div>
            ),
          },
          {
            id: 'owner',
            title: 'Majitel / chovatel',
            defaultWidth: 'q2',
            content: owner ? (
              <button
                type="button"
                className="vet-assoc-item"
                onClick={() => onOpenClient(owner)}
              >
                <strong style={{ fontSize: 14.5, color: 'var(--vet-iris)' }}>
                  {owner.displayName}
                </strong>
                <span style={{ fontSize: 13, color: 'var(--vet-text-muted)' }}>
                  {owner.phone}
                  {owner.billingAddress.city ? ` · ${owner.billingAddress.city}` : ''}
                </span>
                <span style={{ fontSize: 12.5, color: 'var(--vet-iris)', marginTop: 4 }}>
                  Otevřít profil majitele →
                </span>
              </button>
            ) : (
              <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>
                Majitel nenalezen.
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
                Celá historie ({timelineItems.length})
              </Button>
            ),
            content: loadingVisits ? (
              <div style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>
                Načítám historii…
              </div>
            ) : timelineItems.length === 0 ? (
              <div style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>
                Zatím nejsou evidovány žádné návštěvy ani události.
              </div>
            ) : (
              <div className="vet-timeline">
                {timelineItems.slice(0, 6).map(renderTimelineCard)}
              </div>
            ),
          },
          {
            id: 'info',
            title: 'Informace o pacientovi',
            defaultWidth: 'q2',
            content: (
              <div className="vet-attr-list">
                <div className="vet-attr-row">
                  <span className="vet-attr-label">Interní UID</span>
                  <span className="vet-attr-value tabular-nums">{patient.uid}</span>
                </div>
                <div className="vet-attr-row">
                  <span className="vet-attr-label">Druh</span>
                  <span className="vet-attr-value">{patient.speciesName}</span>
                </div>
                <div className="vet-attr-row">
                  <span className="vet-attr-label">Plemeno / varianta</span>
                  <span className="vet-attr-value">{patient.breed || 'Neuvedeno'}</span>
                </div>
                <div className="vet-attr-row">
                  <span className="vet-attr-label">Latinský název</span>
                  <span className="vet-attr-value">{patient.latinName || '—'}</span>
                </div>
                <div className="vet-attr-row">
                  <span className="vet-attr-label">Čeleď / ITIS TSN</span>
                  <span className="vet-attr-value tabular-nums">
                    {patient.familyName ?? '—'} ({patient.itisTsn ?? '—'})
                  </span>
                </div>
                <div className="vet-attr-row">
                  <span className="vet-attr-label">Externí identifikátory</span>
                  <span className="vet-attr-value">
                    {patient.externalIds.length > 0
                      ? patient.externalIds
                          .map((e) => `${formatExternalIdType(e.type)}: ${e.value}`)
                          .join(', ')
                      : 'Bez čipu / známky'}
                  </span>
                </div>
                {patient.isGroup && (
                  <div className="vet-attr-row">
                    <span className="vet-attr-label">Skupinová karta</span>
                    <span className="vet-attr-value">{patient.animalCount} ks</span>
                  </div>
                )}
                {patient.wildlifeOriginNote && (
                  <div className="vet-attr-row">
                    <span className="vet-attr-label">Místo nálezu</span>
                    <span className="vet-attr-value">
                      {applyCzechTypography(patient.wildlifeOriginNote)}
                    </span>
                  </div>
                )}
              </div>
            ),
          },
          {
            id: 'qr',
            title: 'QR karta pacienta',
            defaultWidth: 'q2',
            content: <PatientQrCard patient={patient} ownerName={owner?.displayName} frameless />,
          },
          ...(m01Enabled
            ? [
                {
                  id: 'photos',
                  title: 'Fotodokumentace',
                  defaultWidth: 'q2' as const,
                  headerAction: (
                    <Button
                      type="button"
                      variant="tertiary"
                      size="sm"
                      onClick={() => setActiveTab('photos')}
                    >
                      Galerie ({photos.length})
                    </Button>
                  ),
                  content: loadingPhotos ? (
                    <div style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>
                      Načítám fotografie…
                    </div>
                  ) : photos.length === 0 ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13.5, color: 'var(--vet-text-muted)' }}>
                      <span>Zatím žádné snímky z terénu či ordinace.</span>
                      <div>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() => setActiveTab('photos')}
                        >
                          <Camera size={14} /> Nahrát fotografii
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
                      {photos.slice(0, 4).map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setActiveTab('photos')}
                          style={{
                            padding: 0,
                            border: '1px solid var(--vet-border)',
                            borderRadius: 12,
                            overflow: 'hidden',
                            background: '#ffffff',
                            textAlign: 'left',
                            cursor: 'pointer',
                          }}
                        >
                          <img
                            src={p.dataUrl}
                            alt={p.caption}
                            style={{ width: '100%', height: 92, objectFit: 'cover', display: 'block' }}
                          />
                          <div
                            style={{
                              padding: '6px 8px',
                              fontSize: 12,
                              fontWeight: 600,
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {p.caption}
                          </div>
                        </button>
                      ))}
                    </div>
                  ),
                },
                {
                  id: 'weights_dosage',
                  title: 'Hmotnost a kalkulačka dávek',
                  defaultWidth: 'q2' as const,
                  content: (
                    <PatientWeightDosageCard
                      weights={weights}
                      loading={loadingWeights}
                      onAddWeight={handleAddWeight}
                      onDeleteWeight={handleDeleteWeight}
                    />
                  ),
                },
              ]
            : []),
          ...(patient.ownerHistory.length > 0
            ? [
                {
                  id: 'owner_history',
                  title: 'Historie majitelů',
                  defaultWidth: 'q2' as const,
                  content: (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13.5 }}>
                      {patient.ownerHistory.map((h, idx) => (
                        <div
                          key={`${h.clientId}-${idx}`}
                          style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}
                        >
                          <strong>{h.clientName}</strong>
                          <span style={{ color: 'var(--vet-text-muted)' }}>
                            od {formatDateCz(h.fromDate)}
                          </span>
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
            storageKey="vet360:layout:patient-overview"
            blocks={patientOverviewBlocks}
          />
        );
      })()}

      {/* TAB 2: History — Brevo Full-Width Filterable Activity Stream */}
      {activeTab === 'history' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 960 }}>
          <div className="vet-filter-pills">
            {(
              [
                ['all', 'Vše'],
                ['visit', 'Klinické návštěvy'],
                ['medication', 'Medikace'],
                ['calendar', 'Kalendář'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`vet-filter-pill ${
                  historyFilter === key ? 'vet-filter-pill-active' : ''
                }`}
                onClick={() => setHistoryFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ position: 'relative', flex: '1 1 280px', maxWidth: 420 }}>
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
                placeholder="Hledat v diagnózách, lécích a záznamech…"
                style={{ paddingLeft: 36, height: 38, borderRadius: 999 }}
              />
            </div>

            <div style={{ width: 190 }}>
              <Select
                value={historyPeriod}
                onChange={(e) => setHistoryPeriod(e.target.value as 'all' | '30d' | '365d')}
              >
                <option value="all">Období: Celá historie</option>
                <option value="30d">Posledních 30 dní</option>
                <option value="365d">Poslední rok</option>
              </Select>
            </div>
          </div>

          <Card title={`Časová osa (${filteredTimeline.length})`}>
            {filteredTimeline.length === 0 ? (
              <div style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>
                Žádné záznamy neodpovídají vybranému filtru.
              </div>
            ) : (
              <div className="vet-timeline">{filteredTimeline.map(renderTimelineCard)}</div>
            )}
          </Card>
        </div>
      )}

      {/* TAB 2B: Fotodokumentace */}
      {activeTab === 'photos' && m01Enabled && (
        <div style={{ maxWidth: 1040 }}>
          <Card
            title="Fotodokumentace pacienta"
            subtitle="Klinické snímky z ordinace i mobilní aplikace v terénu včetně vazby na konkrétní návštěvu."
          >
            <PatientPhotoGallery
              photos={photos}
              visits={visits}
              loading={loadingPhotos}
              onUpload={handleUploadPhotos}
              onDelete={handleDeletePhoto}
            />
          </Card>
        </div>
      )}

      {/* TAB 3: Poznámky — 1 RichTextSlashEditor */}
      {activeTab === 'notes' && (
        <div style={{ maxWidth: 960 }}>
          <Card
            title="Poznámky k pacientovi"
            subtitle="Podporuje formátování, diktování hlasem i „/“ příkazy (nadpis, úkol, tabulka, upozornění)."
            action={
              <Button
                type="button"
                variant={notesDirty ? 'primary' : 'secondary'}
                size="sm"
                disabled={savingNote || !notesDirty}
                onClick={saveNotes}
              >
                {savingNote ? 'Ukládám…' : 'Uložit'}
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
                placeholder="Napište poznámku k pacientovi nebo stiskněte „/“ pro vložení nadpisu, úkolu, tabulky…"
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

      {/* CUSTOM TABS — 1 RichTextSlashEditor per tab */}
      {activeCustomTab && (
        <div style={{ maxWidth: 960 }}>
          <Card
            title={activeCustomTab.title.trim() || 'Vlastní záložka'}
            subtitle="Jedno přehledné pole s formátováním, diktováním i „/“ příkazy."
            action={
              <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <Button
                  type="button"
                  variant="tertiary"
                  size="sm"
                  title="Přejmenovat záložku"
                  onClick={() =>
                    setRenamingTabId((id) =>
                      id === activeCustomTab.id ? null : activeCustomTab.id
                    )
                  }
                >
                  <Pencil size={14} />
                </Button>
                <Button
                  type="button"
                  variant={customTabsDirty ? 'primary' : 'secondary'}
                  size="sm"
                  disabled={savingCustomTab || !customTabsDirty}
                  onClick={() => saveCustomTabs()}
                >
                  {savingCustomTab ? 'Ukládám…' : 'Uložit'}
                </Button>
                <Button
                  type="button"
                  variant="tertiary"
                  size="sm"
                  title="Smazat tuto záložku"
                  onClick={() => deleteCustomTab(activeCustomTab.id)}
                >
                  <Trash2 size={14} />
                </Button>
              </div>
            }
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {renamingTabId === activeCustomTab.id && (
                <Field label="Název záložky">
                  <Input
                    value={activeCustomTab.title}
                    onChange={(e) => updateActiveTabTitle(e.target.value)}
                    placeholder="Např. Dieta, Kopyta, Rehabilitace…"
                    autoFocus
                  />
                </Field>
              )}
              <RichTextSlashEditor
                value={getSingleTabHtml(activeCustomTab)}
                onChange={updateSingleTabHtml}
                minHeight={300}
                placeholder={`Zapište údaje pro „${activeCustomTab.title || 'záložku'}“ nebo stiskněte „/“ pro bloky…`}
              />
              {customTabStatus && (
                <div style={{ fontSize: 13, color: 'var(--vet-forest)', fontWeight: 600 }}>
                  {customTabStatus}
                </div>
              )}
            </div>
          </Card>
        </div>
      )}
    </div>
  );
};
