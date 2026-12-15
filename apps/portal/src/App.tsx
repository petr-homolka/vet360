import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  FileText,
  LogOut,
  Plus,
  Printer,
  QrCode,
  Receipt,
  Stethoscope,
} from 'lucide-react';
import {
  applyCzechTypography,
  CATEGORY_SHORT_LABELS,
  getSpeciesByCategory,
  type CalendarEvent,
  type Client,
  type Patient,
  type PatientCategory,
  type Practice,
  type PracticeModuleFlags,
  type SpeciesTaxonomyEntry,
  type User,
} from '@vet360/shared-domain';
import { DEFAULT_MODULE_FLAGS } from '@vet360/module-sdk';
import { clearVet360OfflineCache } from '@vet360/offline-sync';
import {
  applyAppearancePreferences,
  AutocompleteInput,
  Badge,
  Button,
  Card,
  createApiClient,
  DataTable,
  DatePicker,
  Field,
  formatCalendarStatus,
  formatDateCz,
  formatVisitStatus,
  Input,
  loadAppearancePreferences,
  LoginCard,
  PageHeader,
  PatientQrCard,
  resolveApiBaseUrl,
  Select,
  SlideoutDrawer,
  SpeciesIcon,
  Textarea,
  UnderlineTabs,
  type PatientPhotoItem,
} from '@vet360/ui';
import { PortalDocumentDrawer, PortalPatientDrawer } from './PortalComponents.js';
import {
  formatDocTypeCz,
  formatLocalTimeCz,
  formatMoneyCzk,
  formatRequestPriorityCz,
  formatRequestStatusCz,
  isCreditNoteDocument,
  isDocumentPaid,
  toLocalDateIso,
  type PortalDocument,
  type PortalVisit,
  type PortalVisitRequest,
} from './types.js';

const TOKEN_KEY = 'vet360_portal_token';
type PortalTab = 'overview' | 'patients' | 'reports' | 'appointments' | 'billing';

export const App: React.FC = () => {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(TOKEN_KEY));

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', 'brevo');
    applyAppearancePreferences(loadAppearancePreferences());
  }, []);
  const [user, setUser] = useState<User | null>(null);
  const [practice, setPractice] = useState<Practice | null>(null);
  const [modules, setModules] = useState<PracticeModuleFlags>(DEFAULT_MODULE_FLAGS);
  const [client, setClient] = useState<Client | null>(null);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [visits, setVisits] = useState<PortalVisit[]>([]);
  const [documents, setDocuments] = useState<PortalDocument[]>([]);
  const [visitRequests, setVisitRequests] = useState<PortalVisitRequest[]>([]);

  const [activeTab, setActiveTab] = useState<PortalTab>('overview');
  const [reportPatientFilter, setReportPatientFilter] = useState<string>('all');

  const [detailPatient, setDetailPatient] = useState<Patient | null>(null);
  const [detailPhotos, setDetailPhotos] = useState<PatientPhotoItem[]>([]);
  const [loadingDetailPhotos, setLoadingDetailPhotos] = useState(false);
  const [detailDocument, setDetailDocument] = useState<PortalDocument | null>(null);

  const [prefillOpen, setPrefillOpen] = useState(false);
  const [requestOpen, setRequestOpen] = useState(false);

  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState<PatientCategory>('COMPANION');
  const [speciesText, setSpeciesText] = useState('Pes domácí');
  const [selectedSpeciesEntry, setSelectedSpeciesEntry] = useState<SpeciesTaxonomyEntry | undefined>(
    () => getSpeciesByCategory('COMPANION')[0]
  );
  const [newBreed, setNewBreed] = useState('');
  const [savingPrefill, setSavingPrefill] = useState(false);
  const [prefillError, setPrefillError] = useState<string | null>(null);

  const [reqPatientId, setReqPatientId] = useState('');
  const [reqDate, setReqDate] = useState(() => toLocalDateIso(new Date(Date.now() + 86400_000)));
  const [reqPrio, setReqPrio] = useState<'normal' | 'today' | 'urgent'>('normal');
  const [reqReason, setReqReason] = useState('');
  const [savingRequest, setSavingRequest] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const api = useMemo(
    () =>
      createApiClient({
        baseUrl: resolveApiBaseUrl((import.meta as any).env?.VITE_API_URL),
        getToken: () => token,
      }),
    [token]
  );

  const clearSessionState = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY);
    setToken(null);
    setUser(null);
    setPractice(null);
    setModules(DEFAULT_MODULE_FLAGS);
    setClient(null);
    setPatients([]);
    setEvents([]);
    setVisits([]);
    setDocuments([]);
    setVisitRequests([]);
    setDetailPatient(null);
    setDetailDocument(null);
    setActiveTab('overview');
    setReportPatientFilter('all');
    setReqPatientId('');
    setNotice(null);
    void clearVet360OfflineCache();
  }, []);

  const loadData = useCallback(async () => {
    if (!token) return;
    try {
      const me = await api.get<{ user: User; practice: Practice; modules: PracticeModuleFlags }>(
        '/api/v1/auth/me'
      );
      setUser(me.user);
      setPractice(me.practice);
      setModules(me.modules);

      const [cRes, pRes, calRes, vRes, reqRes, docRes] = await Promise.all([
        api.get<{ clients: Client[] }>('/api/v1/clients'),
        api.get<{ patients: Patient[] }>('/api/v1/patients'),
        api.get<{ events: CalendarEvent[] }>('/api/v1/calendar'),
        me.modules.M01
          ? api.get<{ visits: PortalVisit[] }>('/api/v1/m01/visits').catch(() => ({ visits: [] }))
          : Promise.resolve({ visits: [] }),
        me.modules.M02
          ? api
              .get<{ requests: PortalVisitRequest[] }>('/api/v1/m02/visit-requests')
              .catch(() => ({ requests: [] }))
          : Promise.resolve({ requests: [] }),
        me.modules.M04
          ? api
              .get<{ documents: PortalDocument[] }>('/api/v1/m04/documents')
              .catch(() => ({ documents: [] }))
          : Promise.resolve({ documents: [] }),
      ]);

      setClient(cRes.clients[0] ?? null);
      setPatients(pRes.patients);
      setEvents(calRes.events);
      setVisits(vRes.visits ?? []);
      setVisitRequests(reqRes.requests ?? []);
      setDocuments(docRes.documents ?? []);
      if (pRes.patients.length > 0) {
        setReqPatientId((prev) => prev || pRes.patients[0].id);
      }
    } catch {
      clearSessionState();
    }
  }, [api, clearSessionState, token]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if ((activeTab === 'reports' && !modules.M01) || (activeTab === 'billing' && !modules.M04)) {
      setActiveTab('overview');
    }
  }, [activeTab, modules.M01, modules.M04]);

  useEffect(() => {
    if (!detailPatient || !modules.M01) {
      setDetailPhotos([]);
      return;
    }
    let cancelled = false;
    setLoadingDetailPhotos(true);
    api
      .get<{ photos: PatientPhotoItem[] }>(
        `/api/v1/m01/patients/${encodeURIComponent(detailPatient.id)}/photos`
      )
      .then((res) => {
        if (!cancelled) setDetailPhotos(res.photos ?? []);
      })
      .catch(() => {
        if (!cancelled) setDetailPhotos([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingDetailPhotos(false);
      });
    return () => {
      cancelled = true;
    };
  }, [api, detailPatient, modules.M01]);

  const categorySpecies = useMemo(() => getSpeciesByCategory(newCategory), [newCategory]);
  const matchedPortalTaxonomy = useMemo(() => {
    if (selectedSpeciesEntry && selectedSpeciesEntry.category === newCategory) {
      return selectedSpeciesEntry;
    }
    const q = speciesText.trim().toLowerCase();
    return categorySpecies.find((s) => s.czechName.toLowerCase() === q);
  }, [categorySpecies, newCategory, selectedSpeciesEntry, speciesText]);

  const portalSpeciesCode = matchedPortalTaxonomy?.code ?? '';

  const loadPortalSpeciesOptions = useCallback(
    async (q: string) => {
      const res = await api.get<{ items: SpeciesTaxonomyEntry[] }>(
        `/api/v1/taxonomy/species?category=${newCategory}&q=${encodeURIComponent(q)}&limit=35`
      );
      return res.items.map((s) => ({
        value: s.czechName,
        label: s.czechName,
        subtitle: s.latinName,
        badge: s.subGroup,
        meta: s,
      }));
    },
    [api, newCategory]
  );

  const loadPortalBreedOptions = useCallback(
    async (q: string) => {
      if (!portalSpeciesCode) return [];
      const res = await api.get<{ items: string[] }>(
        `/api/v1/taxonomy/breeds?speciesCode=${encodeURIComponent(portalSpeciesCode)}&q=${encodeURIComponent(q)}&limit=40`
      );
      return res.items.map((b) => ({
        value: b,
        label: b,
      }));
    },
    [api, portalSpeciesCode]
  );

  const patientMap = useMemo(() => new Map(patients.map((p) => [p.id, p])), [patients]);

  const sortedVisits = useMemo(
    () => [...visits].sort((a, b) => b.visitDate.localeCompare(a.visitDate)),
    [visits]
  );

  const filteredReports = useMemo(
    () =>
      reportPatientFilter === 'all'
        ? sortedVisits
        : sortedVisits.filter((v) => v.patientId === reportPatientFilter),
    [reportPatientFilter, sortedVisits]
  );

  const upcomingEvents = useMemo(() => {
    const todayIso = toLocalDateIso();
    return [...events]
      .filter((e) => e.status !== 'cancelled' && e.startAt.slice(0, 10) >= todayIso)
      .sort((a, b) => a.startAt.localeCompare(b.startAt));
  }, [events]);

  const unpaidDocuments = useMemo(
    () => documents.filter((d) => !isDocumentPaid(d)),
    [documents]
  );

  const handleLogin = useCallback(
    async (email: string, password: string) => {
      const res = await api.post<{ token: string }>('/api/v1/auth/login', {
        email,
        password,
        deviceLabel: 'client-portal',
      });
      localStorage.setItem(TOKEN_KEY, res.token);
      setToken(res.token);
    },
    [api]
  );

  const handleCategoryChange = (cat: PatientCategory) => {
    setNewCategory(cat);
    const first = getSpeciesByCategory(cat)[0];
    setSelectedSpeciesEntry(first);
    setSpeciesText(first?.czechName ?? '');
    setNewBreed('');
  };

  const handlePrefillAnimal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingPrefill) return;
    setPrefillError(null);
    setSavingPrefill(true);
    try {
      const sp = matchedPortalTaxonomy;
      const trimmedSpecies = speciesText.trim() || sp?.czechName || 'Jiný druh';
      const derivedCode =
        sp?.code ??
        (trimmedSpecies
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-zA-Z]/g, '')
          .toUpperCase()
          .slice(0, 3) || 'JIN');
      await api.post('/api/v1/patients', {
        name: newName,
        category: newCategory,
        isFoodProducing: sp?.defaultFoodProducing ?? newCategory === 'LIVESTOCK',
        speciesCode: derivedCode,
        speciesName: sp?.czechName ?? trimmedSpecies,
        latinName: sp?.latinName,
        familyName: sp?.familyName,
        itisTsn: sp?.itisTsn,
        breed: newBreed.trim() || undefined,
      });
      setNewName('');
      setNewBreed('');
      setPrefillOpen(false);
      setNotice('Karta nového pacienta byla předvyplněna. Paní veterinářka ji potvrdí při návštěvě.');
      await loadData();
    } catch (err: any) {
      setPrefillError(err?.message ?? 'Kartu se nepodařilo předvyplnit.');
    } finally {
      setSavingPrefill(false);
    }
  };

  const handleRequestVisit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingRequest) return;
    setRequestError(null);
    setSavingRequest(true);
    try {
      await api.post('/api/v1/m02/visit-requests', {
        patientId: reqPatientId || patients[0]?.id,
        preferredDate: reqDate,
        priority: reqPrio,
        reason: reqReason,
      });
      setReqReason('');
      setRequestOpen(false);
      setActiveTab('appointments');
      setNotice('Žádost o výjezd byla odeslána paní veterinářce ke schválení.');
      await loadData();
    } catch (err: any) {
      setRequestError(err?.message ?? 'Nepodařilo se odeslat žádost.');
    } finally {
      setSavingRequest(false);
    }
  };

  if (!token || !user) {
    return (
      <LoginCard
        title="Vetivo · Klientský portál"
        subtitle="Přehled vašich pacientů, očkování, pokynů a dokladů k úhradě"
        defaultEmail="klient@vet360.cz"
        defaultPassword="vet360-demo"
        onLogin={handleLogin}
      />
    );
  }

  const latestVisit = sortedVisits[0] ?? null;

  return (
    <div style={{ minHeight: '100vh', background: 'var(--vet-bg)' }}>
      <header
        className="no-print"
        style={{
          height: 64,
          background: 'var(--vet-sidebar-bg)',
          borderBottom: '1px solid var(--vet-border)',
          padding: '0 24px',
        }}
      >
        <div
          style={{
            maxWidth: 1140,
            margin: '0 auto',
            height: '100%',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: 10,
                background: 'var(--vet-brand-green)',
                color: '#ffffff',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Stethoscope size={18} />
            </div>
            <div>
              <strong className="vet-heading" style={{ fontSize: 16 }}>
                {practice?.name ?? 'Vetivo'} · Klientský portál
              </strong>
              <span style={{ fontSize: 14, color: 'var(--vet-text-muted)', marginLeft: 10 }}>
                {client?.displayName ?? user.fullName}
              </span>
            </div>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              void api.post('/api/v1/auth/logout', {}).catch(() => undefined);
              clearSessionState();
            }}
          >
            <LogOut size={14} /> Odhlásit se
          </Button>
        </div>
      </header>

      <main
        style={{
          maxWidth: 1140,
          margin: '0 auto',
          padding: '28px 24px 56px',
          display: 'flex',
          flexDirection: 'column',
          gap: 24,
        }}
      >
        <PageHeader
          title={client?.displayName ?? user.fullName}
          subtitle="Kompletní přehled vašich pacientů, zpráv z ošetření, termínů i dokladů."
          actions={
            <div className="no-print" style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <Button
                variant="secondary"
                onClick={() => {
                  setPrefillError(null);
                  setPrefillOpen(true);
                }}
              >
                <Plus size={16} /> Předvyplnit nového pacienta
              </Button>
              {modules.M02 && (
                <Button
                  onClick={() => {
                    setRequestError(null);
                    setRequestOpen(true);
                  }}
                >
                  <Calendar size={16} /> Požádat o výjezd
                </Button>
              )}
            </div>
          }
        />

        {notice && (
          <Card tone="mint">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <span style={{ fontWeight: 600, color: 'var(--vet-success)' }}>{notice}</span>
              <Button variant="tertiary" size="sm" onClick={() => setNotice(null)}>
                Skrýt
              </Button>
            </div>
          </Card>
        )}

        <div className="no-print">
          <UnderlineTabs
            activeId={activeTab}
            onChange={(id) => setActiveTab(id as PortalTab)}
            tabs={[
              { id: 'overview', label: 'Přehled' },
              { id: 'patients', label: 'Moji pacienti', count: patients.length },
              ...(modules.M01
                ? [{ id: 'reports', label: 'Zprávy a pokyny', count: visits.length }]
                : []),
              {
                id: 'appointments',
                label: 'Termíny a výjezdy',
                count: events.length + visitRequests.length,
              },
              ...(modules.M04
                ? [
                    {
                      id: 'billing',
                      label: 'Doklady a platby',
                      count: documents.length,
                    },
                  ]
                : []),
            ]}
          />
        </div>

        {/* TAB 1: Přehled */}
        {activeTab === 'overview' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                gap: 16,
              }}
            >
              <Card>
                <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>Moji pacienti</div>
                <div className="tabular-nums" style={{ fontSize: 28, fontWeight: 700, marginTop: 6 }}>
                  {patients.length}
                </div>
                <div style={{ marginTop: 8 }}>
                  <Button variant="tertiary" size="sm" onClick={() => setActiveTab('patients')}>
                    Zobrazit průkazy →
                  </Button>
                </div>
              </Card>

              <Card>
                <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>Nadcházející termíny</div>
                <div className="tabular-nums" style={{ fontSize: 28, fontWeight: 700, marginTop: 6 }}>
                  {upcomingEvents.length}
                </div>
                <div style={{ marginTop: 8 }}>
                  <Button variant="tertiary" size="sm" onClick={() => setActiveTab('appointments')}>
                    Kalendář a žádosti →
                  </Button>
                </div>
              </Card>

              <Card tone={unpaidDocuments.length > 0 ? 'cream' : 'default'}>
                <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>Neuhrazené doklady</div>
                <div className="tabular-nums" style={{ fontSize: 28, fontWeight: 700, marginTop: 6 }}>
                  {modules.M04 ? unpaidDocuments.length : '—'}
                </div>
                <div style={{ marginTop: 8 }}>
                  {modules.M04 ? (
                    <Button variant="tertiary" size="sm" onClick={() => setActiveTab('billing')}>
                      {unpaidDocuments.length > 0 ? 'Zaplatit přes QR →' : 'Všechny doklady →'}
                    </Button>
                  ) : (
                    <span style={{ fontSize: 13, color: 'var(--vet-text-muted)' }}>Fakturace vypnuta</span>
                  )}
                </div>
              </Card>

              <Card>
                <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>Poslední návštěva</div>
                <div className="tabular-nums" style={{ fontSize: 22, fontWeight: 700, marginTop: 8 }}>
                  {!modules.M01
                    ? '—'
                    : latestVisit
                      ? formatDateCz(latestVisit.visitDate)
                      : 'Zatím žádná'}
                </div>
                <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)', marginTop: 6 }}>
                  {!modules.M01
                    ? 'Klinické zprávy jsou v této praxi vypnuté'
                    : latestVisit
                      ? [patientMap.get(latestVisit.patientId)?.name, latestVisit.diagnosisText]
                          .filter(Boolean)
                          .join(': ')
                      : 'Zatím bez záznamů'}
                </div>
              </Card>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
                gap: 18,
              }}
            >
              <Card
                title="Nejbližší naplánovaná událost"
                action={
                  <Button variant="tertiary" size="sm" onClick={() => setActiveTab('appointments')}>
                    Všechny termíny
                  </Button>
                }
              >
                {upcomingEvents[0] ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <strong style={{ fontSize: 16 }}>
                      {applyCzechTypography(upcomingEvents[0].title)}
                    </strong>
                    <div className="tabular-nums" style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>
                      {formatDateCz(upcomingEvents[0].startAt)}
                      {!upcomingEvents[0].allDay && formatLocalTimeCz(upcomingEvents[0].startAt)
                        ? ` v ${formatLocalTimeCz(upcomingEvents[0].startAt)}`
                        : ''}
                      {upcomingEvents[0].patientId && patientMap.get(upcomingEvents[0].patientId)?.name
                        ? ` · ${patientMap.get(upcomingEvents[0].patientId)?.name}`
                        : ''}
                    </div>
                    <div>
                      <Badge tone="info">{formatCalendarStatus(upcomingEvents[0].status)}</Badge>
                    </div>
                  </div>
                ) : (
                  <div style={{ fontSize: 14.5, color: 'var(--vet-text-muted)' }}>
                    Aktuálně nemáte naplánovaný žádný další termín.
                  </div>
                )}
              </Card>

              <Card
                tone={latestVisit?.clientInstructions ? 'mint' : 'default'}
                title="Poslední pokyny od paní veterinářky"
                action={
                  modules.M01 && (
                    <Button variant="tertiary" size="sm" onClick={() => setActiveTab('reports')}>
                      Všechny zprávy
                    </Button>
                  )
                }
              >
                {!modules.M01 ? (
                  <div style={{ fontSize: 14.5, color: 'var(--vet-text-muted)' }}>
                    Sdílení klinických zpráv a pokynů není v této praxi aktivní.
                  </div>
                ) : latestVisit ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>
                      {[
                        patientMap.get(latestVisit.patientId)?.name,
                        latestVisit.visitNumber,
                        formatDateCz(latestVisit.visitDate),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                    <div style={{ fontWeight: 600 }}>{applyCzechTypography(latestVisit.diagnosisText)}</div>
                    <div style={{ fontSize: 14.5, whiteSpace: 'pre-wrap' }}>
                      {applyCzechTypography(
                        latestVisit.clientInstructions || 'Bez zvláštních pokynů.'
                      )}
                    </div>
                  </div>
                ) : (
                  <div style={{ fontSize: 14.5, color: 'var(--vet-text-muted)' }}>
                    Zatím nebyly vystaveny žádné klinické pokyny.
                  </div>
                )}
              </Card>
            </div>
          </div>
        )}

        {/* TAB 2: Moji pacienti */}
        {activeTab === 'patients' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            {patients.length === 0 ? (
              <Card>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 15, color: 'var(--vet-text-muted)' }}>
                    Zatím zde nemáte evidované žádné pacienty.
                  </span>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setPrefillError(null);
                      setPrefillOpen(true);
                    }}
                  >
                    <Plus size={15} /> Předvyplnit nového pacienta
                  </Button>
                </div>
              </Card>
            ) : (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))',
                  gap: 18,
                }}
              >
                {patients.map((p) => {
                const patientVisitsCount = visits.filter((v) => v.patientId === p.id).length;
                return (
                  <Card key={p.id}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <SpeciesIcon
                            category={p.category}
                            species={p.speciesName}
                            size={24}
                          />
                          <div>
                            <strong style={{ fontSize: 18 }}>{p.name}</strong>
                            <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>
                              {p.speciesName}
                              {p.breed ? ` · ${p.breed}` : ''} ·{' '}
                              <span className="tabular-nums">{p.uid}</span>
                            </div>
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                          <Badge tone="neutral">{CATEGORY_SHORT_LABELS[p.category]}</Badge>
                          {p.isFoodProducing && <Badge tone="warning">Potravinové</Badge>}
                        </div>
                      </div>

                      {p.clinicalAlerts.length > 0 && (
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {p.clinicalAlerts.map((al) => (
                            <Badge key={al.id} tone={al.severity === 'high' ? 'danger' : 'warning'}>
                              {al.label}: {al.detail}
                            </Badge>
                          ))}
                        </div>
                      )}

                      <PatientQrCard patient={p} ownerName={client?.displayName} frameless />

                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          paddingTop: 10,
                          borderTop: '1px solid var(--vet-border-subtle)',
                        }}
                      >
                        <span style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>
                          {modules.M01
                            ? `Záznamů návštěv: ${patientVisitsCount}`
                            : 'Klinická historie nepřipojena'}
                        </span>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setDetailPatient(p)}
                        >
                          <FileText size={14} /> Karta a fotodokumentace
                        </Button>
                      </div>
                    </div>
                  </Card>
                );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: Zprávy a pokyny */}
        {activeTab === 'reports' && modules.M01 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <div style={{ width: 280 }}>
                <Select
                  value={reportPatientFilter}
                  onChange={(e) => setReportPatientFilter(e.target.value)}
                >
                  <option value="all">Všichni pacienti ({sortedVisits.length})</option>
                  {patients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.speciesName})
                    </option>
                  ))}
                </Select>
              </div>
              <Button variant="secondary" size="sm" onClick={() => window.print()}>
                <Printer size={15} /> Vytisknout zprávy
              </Button>
            </div>

            {filteredReports.length === 0 ? (
              <Card>Zatím nebyly zaznamenány žádné zprávy z vyšetření.</Card>
            ) : (
              filteredReports.map((v) => {
                const pat = patientMap.get(v.patientId);
                return (
                  <Card
                    key={v.id}
                    title={`${v.visitNumber} · ${pat ? `${pat.name} (${pat.speciesName})` : v.patientId}`}
                    subtitle={formatDateCz(v.visitDate)}
                    action={
                      <Badge tone={v.status === 'completed' ? 'success' : 'info'}>
                        {formatVisitStatus(v.status)}
                      </Badge>
                    }
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, fontSize: 15 }}>
                      <div>
                        <strong>Diagnóza:</strong> {applyCzechTypography(v.diagnosisText)}
                      </div>
                      {v.anamnesis && (
                        <div>
                          <strong>Anamnéza:</strong> {applyCzechTypography(v.anamnesis)}
                        </div>
                      )}
                      {v.clinicalFindings && (
                        <div>
                          <strong>Nález:</strong> {applyCzechTypography(v.clinicalFindings)}
                        </div>
                      )}
                      {v.prescriptions.length > 0 && (
                        <div>
                          <strong>Předepsaná medikace:</strong>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 6 }}>
                            {v.prescriptions.map((rx) => (
                              <div
                                key={rx.id}
                                style={{
                                  padding: '8px 12px',
                                  borderRadius: 10,
                                  border: '1px solid var(--vet-border)',
                                  background: 'var(--vet-surface-subtle)',
                                  fontSize: 14,
                                }}
                              >
                                <strong>{rx.medicineName}</strong> · {rx.dosage} · {rx.frequency} ·{' '}
                                {rx.duration}
                                {rx.nextReviewDate
                                  ? ` · Kontrola ${formatDateCz(rx.nextReviewDate)}`
                                  : ''}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                      {v.clientInstructions && (
                        <div
                          style={{
                            padding: 14,
                            borderRadius: 12,
                            background: '#f2fcf6',
                            border: '1px solid #ccebd8',
                          }}
                        >
                          <strong style={{ display: 'block', marginBottom: 4, color: 'var(--vet-brand-green)' }}>
                            Pokyny pro majitele
                          </strong>
                          <div style={{ whiteSpace: 'pre-wrap' }}>
                            {applyCzechTypography(v.clientInstructions)}
                          </div>
                        </div>
                      )}
                    </div>
                  </Card>
                );
              })
            )}
          </div>
        )}

        {/* TAB 4: Termíny a výjezdy */}
        {activeTab === 'appointments' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
            <section>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, gap: 12, flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 600 }}>
                  Kalendář termínů a ochranných lhůt
                </h2>
                {modules.M02 && (
                  <Button
                    size="sm"
                    onClick={() => {
                      setRequestError(null);
                      setRequestOpen(true);
                    }}
                  >
                    <Calendar size={15} /> Nová žádost o výjezd
                  </Button>
                )}
              </div>
              <DataTable
                rows={events}
                rowKey={(e) => e.id}
                emptyText="Zatím žádné naplánované události."
                columns={[
                  {
                    key: 'title',
                    header: 'Událost',
                    render: (e) => <span style={{ fontWeight: 600 }}>{applyCzechTypography(e.title)}</span>,
                  },
                  {
                    key: 'patient',
                    header: 'Pacient',
                    render: (e) => (e.patientId ? patientMap.get(e.patientId)?.name ?? '—' : '—'),
                  },
                  {
                    key: 'when',
                    header: 'Termín',
                    numeric: true,
                    render: (e) =>
                      !e.allDay && formatLocalTimeCz(e.startAt)
                        ? `${formatDateCz(e.startAt)} v ${formatLocalTimeCz(e.startAt)}`
                        : formatDateCz(e.startAt),
                  },
                  {
                    key: 'status',
                    header: 'Stav',
                    render: (e) => <Badge tone="info">{formatCalendarStatus(e.status)}</Badge>,
                  },
                ]}
              />
            </section>

            {modules.M02 && (
              <section>
                <h2 style={{ margin: '0 0 14px 0', fontSize: '1.25rem', fontWeight: 600 }}>
                  Odeslané žádosti o výjezd ({visitRequests.length})
                </h2>
                <DataTable
                  rows={visitRequests}
                  rowKey={(r) => r.id}
                  emptyText="Zatím jste neodeslali žádnou žádost o výjezd."
                  columns={[
                    {
                      key: 'date',
                      header: 'Preferovaný termín',
                      numeric: true,
                      render: (r) => formatDateCz(r.preferredDate),
                    },
                    {
                      key: 'patient',
                      header: 'Pacient',
                      render: (r) =>
                        r.patientId ? patientMap.get(r.patientId)?.name ?? 'Neuveden' : 'Neuveden',
                    },
                    {
                      key: 'prio',
                      header: 'Naléhavost',
                      render: (r) => formatRequestPriorityCz(r.priority),
                    },
                    {
                      key: 'reason',
                      header: 'Důvod výjezdu',
                      render: (r) => applyCzechTypography(r.reason),
                    },
                    {
                      key: 'status',
                      header: 'Stav',
                      render: (r) => {
                        const info = formatRequestStatusCz(r.status);
                        return <Badge tone={info.tone}>{info.label}</Badge>;
                      },
                    },
                  ]}
                />
              </section>
            )}
          </div>
        )}

        {/* TAB 5: Doklady a platby */}
        {activeTab === 'billing' && modules.M04 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <DataTable
              rows={documents}
              rowKey={(d) => d.id}
              onRowClick={(d) => setDetailDocument(d)}
              emptyText="Zatím nemáte vystaveny žádné účetní doklady."
              columns={[
                {
                  key: 'num',
                  header: 'Doklad',
                  numeric: true,
                  render: (d) => (
                    <div>
                      <strong>{d.docNumber}</strong>
                      <div style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>
                        {formatDocTypeCz(d.docType)} · VS {d.variableSymbol}
                      </div>
                    </div>
                  ),
                },
                {
                  key: 'pat',
                  header: 'Pacient',
                  render: (d) =>
                    d.patientId ? patientMap.get(d.patientId)?.name ?? '—' : 'Bez přiřazeného pacienta',
                },
                {
                  key: 'issued',
                  header: 'Vystaveno / splatnost',
                  numeric: true,
                  render: (d) => (
                    <div className="tabular-nums">
                      <div>{formatDateCz(d.issuedAt)}</div>
                      {d.dueDate && (
                        <div style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>
                          Splatnost {formatDateCz(d.dueDate)}
                        </div>
                      )}
                    </div>
                  ),
                },
                {
                  key: 'total',
                  header: 'Částka',
                  numeric: true,
                  render: (d) => (
                    <strong className="tabular-nums">{formatMoneyCzk(d.totalGross)}</strong>
                  ),
                },
                {
                  key: 'status',
                  header: 'Stav platby',
                  render: (d) => {
                    const isCredit = isCreditNoteDocument(d);
                    const paid = isDocumentPaid(d);
                    return (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <Badge tone={isCredit ? 'info' : paid ? 'success' : 'warning'}>
                          {isCredit ? 'Dobropis' : paid ? 'Uhrazeno' : 'K úhradě'}
                        </Badge>
                        {!paid && !isCredit && d.spaydQr && (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDetailDocument(d);
                            }}
                          >
                            <QrCode size={14} /> QR platba
                          </Button>
                        )}
                        {(paid || isCredit) && (
                          <Button
                            type="button"
                            variant="tertiary"
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDetailDocument(d);
                            }}
                          >
                            <Receipt size={14} /> Detail
                          </Button>
                        )}
                      </div>
                    );
                  },
                },
              ]}
            />
          </div>
        )}
      </main>

      <PortalPatientDrawer
        patient={detailPatient}
        visits={visits}
        photos={detailPhotos}
        loadingPhotos={loadingDetailPhotos}
        onClose={() => setDetailPatient(null)}
      />

      <PortalDocumentDrawer
        doc={detailDocument}
        patientName={
          detailDocument?.patientId ? patientMap.get(detailDocument.patientId)?.name : undefined
        }
        onClose={() => setDetailDocument(null)}
      />

      <SlideoutDrawer
        open={prefillOpen}
        title="Předvyplnit kartu nového pacienta"
        subtitle="Údaje paní veterinářka zkontroluje a potvrdí při návštěvě."
        width={500}
        onClose={() => setPrefillOpen(false)}
        footer={
          <>
            <Button
              type="button"
              variant="tertiary"
              onClick={() => setPrefillOpen(false)}
              disabled={savingPrefill}
            >
              Zrušit
            </Button>
            <Button type="submit" form="portal-prefill-form" disabled={savingPrefill}>
              {savingPrefill ? 'Ukládám…' : 'Předvyplnit kartu'}
            </Button>
          </>
        }
      >
        <form
          id="portal-prefill-form"
          onSubmit={handlePrefillAnimal}
          style={{ display: 'flex', flexDirection: 'column', gap: 18 }}
        >
          {prefillError && (
            <div
              style={{
                padding: '10px 14px',
                borderRadius: 12,
                background: '#ffecee',
                color: '#b51d37',
                fontSize: 14,
                fontWeight: 500,
              }}
            >
              {prefillError}
            </div>
          )}

          <Field label="Kategorie pacienta" required>
            <div className="vet-segment-grid" role="radiogroup" aria-label="Kategorie pacienta">
              {(['COMPANION', 'EQUINE', 'LIVESTOCK', 'EXOTIC', 'WILDLIFE'] as PatientCategory[]).map(
                (cat) => {
                  const active = cat === newCategory;
                  return (
                    <button
                      key={cat}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      className={`vet-segment-pill ${active ? 'vet-segment-pill-active' : ''}`}
                      onClick={() => handleCategoryChange(cat)}
                    >
                      <span style={{ fontWeight: 600 }}>{CATEGORY_SHORT_LABELS[cat]}</span>
                    </button>
                  );
                }
              )}
            </div>
          </Field>

          <Field label="Jméno pacienta" required>
            <Input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Např. Max"
              required
            />
          </Field>

          <Field label={`Druh (${CATEGORY_SHORT_LABELS[newCategory]})`} required>
            <AutocompleteInput
              listKey={`portal-species-${newCategory}`}
              value={speciesText}
              onChange={(val) => {
                setSpeciesText(val);
                const exact = categorySpecies.find(
                  (s) => s.czechName.toLowerCase() === val.trim().toLowerCase()
                );
                setSelectedSpeciesEntry(exact);
              }}
              onSelect={(opt) => {
                const entry = opt.meta as SpeciesTaxonomyEntry | undefined;
                setSelectedSpeciesEntry(entry);
                setSpeciesText(entry?.czechName ?? opt.value);
                setNewBreed('');
              }}
              onClear={() => {
                setSelectedSpeciesEntry(undefined);
                setSpeciesText('');
                setNewBreed('');
              }}
              options={categorySpecies.map((s) => ({
                value: s.czechName,
                label: s.czechName,
                subtitle: s.latinName,
                badge: s.subGroup,
                meta: s,
              }))}
              loadOptions={loadPortalSpeciesOptions}
              minQueryLength={0}
              allowCreate
              createLabel="Přidat vlastní druh"
              placeholder="Vyberte nebo napište druh…"
              required
            />
          </Field>

          <Field label="Plemeno">
            <AutocompleteInput
              listKey={`portal-breeds-${newCategory}-${matchedPortalTaxonomy?.code ?? 'custom'}`}
              value={newBreed}
              onChange={setNewBreed}
              onClear={() => setNewBreed('')}
              options={(matchedPortalTaxonomy?.commonBreeds ?? []).map((b) => ({
                value: b,
                label: b,
              }))}
              loadOptions={portalSpeciesCode ? loadPortalBreedOptions : undefined}
              minQueryLength={0}
              allowCreate
              createLabel="Přidat plemeno"
              placeholder="Nepovinné"
            />
          </Field>
        </form>
      </SlideoutDrawer>

      <SlideoutDrawer
        open={requestOpen}
        title="Požádat o výjezd paní veterinářky"
        subtitle="Žádost se zařadí do fronty ke schválení podle naléhavosti."
        onClose={() => setRequestOpen(false)}
        footer={
          <>
            <Button
              type="button"
              variant="tertiary"
              onClick={() => setRequestOpen(false)}
              disabled={savingRequest}
            >
              Zrušit
            </Button>
            <Button type="submit" form="portal-request-form" disabled={savingRequest}>
              {savingRequest ? 'Odesílám…' : 'Odeslat žádost'}
            </Button>
          </>
        }
      >
        <form
          id="portal-request-form"
          onSubmit={handleRequestVisit}
          style={{ display: 'flex', flexDirection: 'column', gap: 18 }}
        >
          {requestError && (
            <div
              style={{
                padding: '10px 14px',
                borderRadius: 12,
                background: '#ffecee',
                color: '#b51d37',
                fontSize: 14,
                fontWeight: 500,
              }}
            >
              {requestError}
            </div>
          )}

          {patients.length > 0 && (
            <Field label="Pacient">
              <Select value={reqPatientId} onChange={(e) => setReqPatientId(e.target.value)}>
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.speciesName})
                  </option>
                ))}
              </Select>
            </Field>
          )}

          <Field label="Preferované datum" required>
            <DatePicker value={reqDate} onChange={setReqDate} required />
          </Field>

          <Field label="Naléhavost">
            <Select value={reqPrio} onChange={(e) => setReqPrio(e.target.value as any)}>
              <option value="normal">Běžné plánování</option>
              <option value="today">Dnes</option>
              <option value="urgent">Akutní stav</option>
            </Select>
          </Field>

          <Field label="Důvod výjezdu" required>
            <Textarea
              rows={4}
              style={{ minHeight: 120 }}
              fieldHint="Popište obtíže nebo požadovaný zákrok"
              value={reqReason}
              onChange={(e) => setReqReason(e.target.value)}
              placeholder="Např. očkování, kulhání, kontrola po léčbě…"
              required
            />
          </Field>
        </form>
      </SlideoutDrawer>
    </div>
  );
};
