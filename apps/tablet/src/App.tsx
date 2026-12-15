import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LogOut, Plus, Search, Stethoscope } from 'lucide-react';
import {
  applyCzechTypography,
  CATEGORY_LABELS,
  CATEGORY_SHORT_LABELS,
  type CatalogItem,
  type Client,
  type LineItemInput,
  type Patient,
  type PatientCategory,
  type Practice,
  type PracticeModuleFlags,
  type User,
} from '@vet360/shared-domain';
import { DEFAULT_MODULE_FLAGS } from '@vet360/module-sdk';
import { clearVet360OfflineCache, OutboxQueue, useOnlineStatus } from '@vet360/offline-sync';
import {
  ApiError,
  applyAppearancePreferences,
  Badge,
  Button,
  Card,
  createApiClient,
  formatDateCz,
  formatExternalIdType,
  formatPluralCz,
  formatVisitStatus,
  loadAppearancePreferences,
  LoginCard,
  OfflineStatusBar,
  PatientPhotoGallery,
  PatientQrCard,
  resolveApiBaseUrl,
  SpeciesIcon,
  UnderlineTabs,
  type PatientPhotoItem,
} from '@vet360/ui';
import { TabletBillingTab } from './TabletBillingTab.js';
import { TabletConsentTab } from './TabletConsentTab.js';
import { TabletSoapTab, type SoapSubmitPayload } from './TabletSoapTab.js';
import type {
  TabletAdviceTemplate,
  TabletBatch,
  TabletIssuedDocument,
  TabletTabId,
  TabletVisit,
} from './types.js';

const TOKEN_KEY = 'vet360_tablet_token';
const CATEGORIES: PatientCategory[] = ['COMPANION', 'EQUINE', 'LIVESTOCK', 'EXOTIC', 'WILDLIFE'];

export const App: React.FC = () => {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(TOKEN_KEY));

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', 'brevo');
    applyAppearancePreferences(loadAppearancePreferences());
  }, []);
  const [user, setUser] = useState<User | null>(null);
  const [practice, setPractice] = useState<Practice | null>(null);
  const [modules, setModules] = useState<PracticeModuleFlags>(DEFAULT_MODULE_FLAGS);

  const [patients, setPatients] = useState<Patient[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [visits, setVisits] = useState<TabletVisit[]>([]);
  const [adviceTemplates, setAdviceTemplates] = useState<TabletAdviceTemplate[]>([]);
  const [batches, setBatches] = useState<TabletBatch[]>([]);
  const [photos, setPhotos] = useState<PatientPhotoItem[]>([]);
  const [loadingPhotos, setLoadingPhotos] = useState(false);

  const [filter, setFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<PatientCategory | 'ALL'>('ALL');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabletTabId>('card');
  const [pendingCount, setPendingCount] = useState(0);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [linkedSoapContext, setLinkedSoapContext] = useState<{
    key: number;
    anamnesis?: string;
    therapy?: string;
  } | null>(null);

  const online = useOnlineStatus();
  const outboxRef = useRef<OutboxQueue | null>(null);
  if (!outboxRef.current) {
    outboxRef.current = new OutboxQueue(undefined, 'tablet');
  }
  const flushingRef = useRef(false);
  const selectedIdRef = useRef<string | null>(null);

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
    setPatients([]);
    setClients([]);
    setCatalog([]);
    setVisits([]);
    setAdviceTemplates([]);
    setBatches([]);
    setPhotos([]);
    setSelectedId(null);
    setActiveTab('card');
    setSyncNotice(null);
    void clearVet360OfflineCache();
  }, []);

  const refreshPending = useCallback(async () => {
    const items = await outboxRef.current!.list();
    setPendingCount(items.length);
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

      const [pRes, cRes, catRes, vRes, tplRes, batchRes] = await Promise.all([
        api.get<{ patients: Patient[] }>('/api/v1/patients'),
        api.get<{ clients: Client[] }>('/api/v1/clients'),
        api.get<{ items: CatalogItem[] }>('/api/v1/catalog').catch(() => ({ items: [] })),
        me.modules.M01
          ? api.get<{ visits: TabletVisit[] }>('/api/v1/m01/visits').catch(() => ({ visits: [] }))
          : Promise.resolve({ visits: [] }),
        me.modules.M01
          ? api
              .get<{ templates: TabletAdviceTemplate[] }>('/api/v1/m01/advice-templates')
              .catch(() => ({ templates: [] }))
          : Promise.resolve({ templates: [] }),
        me.modules.M03
          ? api.get<{ batches: TabletBatch[] }>('/api/v1/m03/batches').catch(() => ({ batches: [] }))
          : Promise.resolve({ batches: [] }),
      ]);

      setPatients(pRes.patients);
      setClients(cRes.clients);
      setCatalog(catRes.items ?? []);
      setVisits(vRes.visits ?? []);
      setAdviceTemplates(tplRes.templates ?? []);
      setBatches(batchRes.batches ?? []);
      if (pRes.patients.length > 0) {
        setSelectedId((prev) => prev || pRes.patients[0].id);
      }
      await refreshPending();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        clearSessionState();
      } else {
        await refreshPending();
      }
    }
  }, [api, clearSessionState, refreshPending, token]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (
      (!modules.M01 && (activeTab === 'soap' || activeTab === 'history' || activeTab === 'photos')) ||
      (!modules.M04 && activeTab === 'billing')
    ) {
      setActiveTab('card');
    }
  }, [activeTab, modules.M01, modules.M04]);

  const flushOutbox = useCallback(async () => {
    if (!token || !online || flushingRef.current) return;
    flushingRef.current = true;
    try {
      const outbox = outboxRef.current!;
      const current = await outbox.list();
      if (current.length === 0) return;

      const result = await outbox.flush(async (mut) => {
        try {
          if (mut.method === 'POST') {
            await api.post(mut.path, mut.body);
            return { ok: true, status: 200 };
          }
          return { ok: false, status: 400, error: 'Nepodporovaná offline mutace' };
        } catch (err: any) {
          return {
            ok: false,
            status: err instanceof ApiError ? err.status : 0,
            error: err?.message ?? 'Synchronizace selhala',
          };
        }
      });

      await refreshPending();
      if (result.syncedCount > 0) {
        setSyncNotice(
          `Synchronizováno ${formatPluralCz(
            result.syncedCount,
            'offline záznam',
            'offline záznamy',
            'offline záznamů'
          )}.`
        );
        await loadData();
      }
    } finally {
      flushingRef.current = false;
    }
  }, [api, loadData, online, refreshPending, token]);

  useEffect(() => {
    if (online && token) {
      void flushOutbox();
    }
  }, [flushOutbox, online, token]);

  const clientMap = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients]);

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return patients.filter((p) => {
      if (categoryFilter !== 'ALL' && p.category !== categoryFilter) return false;
      if (!q) return true;
      return [p.name, p.uid, p.speciesName, clientMap.get(p.clientId)?.displayName ?? '']
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [categoryFilter, clientMap, filter, patients]);

  const selected = useMemo(
    () => filtered.find((p) => p.id === selectedId) ?? filtered[0] ?? null,
    [filtered, selectedId]
  );
  const activePatientId = selected?.id ?? null;
  selectedIdRef.current = activePatientId;

  useEffect(() => {
    setPhotos([]);
    if (!token || !activePatientId || !modules.M01) {
      setLoadingPhotos(false);
      return;
    }
    let cancelled = false;
    setLoadingPhotos(true);
    api
      .get<{ photos: PatientPhotoItem[] }>(
        `/api/v1/m01/patients/${encodeURIComponent(activePatientId)}/photos`
      )
      .then((res) => {
        if (!cancelled) setPhotos(res.photos ?? []);
      })
      .catch(() => {
        if (!cancelled) setPhotos([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingPhotos(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activePatientId, api, modules.M01, token]);

  const selectedVisits = useMemo(() => {
    if (!selected) return [];
    return visits
      .filter((v) => v.patientId === selected.id)
      .sort((a, b) => b.visitDate.localeCompare(a.visitDate));
  }, [selected, visits]);

  const handleLogin = useCallback(
    async (email: string, password: string) => {
      const res = await api.post<{ token: string }>('/api/v1/auth/login', {
        email,
        password,
        deviceLabel: 'tablet-pwa',
      });
      localStorage.setItem(TOKEN_KEY, res.token);
      setToken(res.token);
    },
    [api]
  );

  const handleSaveSoapVisit = useCallback(
    async (payload: SoapSubmitPayload): Promise<{ queued: boolean; visitNumber?: string }> => {
      const body = {
        patientId: payload.patientId,
        visitDate: new Date().toISOString(),
        status: 'completed',
        anamnesis: payload.anamnesis,
        clinicalFindings: payload.clinicalFindings,
        diagnosisText: payload.diagnosisText,
        therapySummary: payload.therapySummary,
        clientInstructions: payload.clientInstructions,
        privateNotes: payload.privateNotes,
        prescriptions: payload.prescriptions,
      };

      if (!online) {
        await outboxRef.current!.enqueue({ method: 'POST', path: '/api/v1/m01/visits', body });
        await refreshPending();
        return { queued: true };
      }

      try {
        const res = await api.post<{ visit: TabletVisit }>('/api/v1/m01/visits', body);
        await loadData();
        return { queued: false, visitNumber: res.visit.visitNumber };
      } catch (err) {
        if (err instanceof TypeError) {
          await outboxRef.current!.enqueue({ method: 'POST', path: '/api/v1/m01/visits', body });
          await refreshPending();
          return { queued: true };
        }
        throw err;
      }
    },
    [api, loadData, online, refreshPending]
  );

  const handleUploadPhotos = useCallback(
    async (items: Array<{ caption: string; dataUrl: string; visitId?: string }>) => {
      const targetPatientId = selected?.id;
      if (!targetPatientId) return;
      for (const item of items) {
        const res = await api.post<{ photo: PatientPhotoItem }>(
          `/api/v1/m01/patients/${encodeURIComponent(targetPatientId)}/photos`,
          {
            caption: item.caption,
            dataUrl: item.dataUrl,
            visitId: item.visitId,
          }
        );
        if (selectedIdRef.current === targetPatientId) {
          setPhotos((prev) => [res.photo, ...prev]);
        }
      }
    },
    [api, selected?.id]
  );

  const handleDeletePhoto = useCallback(
    async (photoId: string) => {
      await api.del(`/api/v1/m01/photos/${encodeURIComponent(photoId)}`);
      setPhotos((prev) => prev.filter((p) => p.id !== photoId));
    },
    [api]
  );

  const handleSaveSignatureToCard = useCallback(
    async (caption: string, dataUrl: string) => {
      const targetPatientId = selected?.id;
      if (!targetPatientId) return;
      const res = await api.post<{ photo: PatientPhotoItem }>(
        `/api/v1/m01/patients/${encodeURIComponent(targetPatientId)}/photos`,
        { caption, dataUrl }
      );
      if (selectedIdRef.current === targetPatientId) {
        setPhotos((prev) => [res.photo, ...prev]);
      }
    },
    [api, selected?.id]
  );

  const handleCreateDocument = useCallback(
    async (payload: {
      docType: 'receipt' | 'invoice';
      clientId: string;
      patientId: string;
      paymentMethod: 'qr' | 'card' | 'cash' | 'bank_transfer';
      items: LineItemInput[];
    }): Promise<TabletIssuedDocument> => {
      const res = await api.post<{ document: TabletIssuedDocument }>('/api/v1/m04/documents', payload);
      return res.document;
    },
    [api]
  );

  if (!token || !user) {
    return (
      <LoginCard
        title="Vetivo Tablet"
        subtitle="Ordinace i stájový tablet · vyšetření, fotodokumentace, podpis chovatele a QR doklad"
        onLogin={handleLogin}
      />
    );
  }

  const selectedOwner = selected ? clientMap.get(selected.clientId) : undefined;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', background: 'var(--vet-bg)' }}>
      <header
        style={{
          height: 60,
          background: 'var(--vet-surface)',
          borderBottom: '1px solid var(--vet-border)',
          padding: '0 24px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
          flexShrink: 0,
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
              {practice?.name ?? 'Vetivo'} · Tablet
            </strong>
            <span style={{ fontSize: 13.5, color: 'var(--vet-text-muted)', marginLeft: 10 }}>
              {user.fullName}
            </span>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <OfflineStatusBar
            online={online}
            pendingCount={pendingCount}
            onSync={() => void flushOutbox()}
          />
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              void api.post('/api/v1/auth/logout', {}).catch(() => undefined);
              clearSessionState();
            }}
          >
            <LogOut size={14} /> Odhlásit
          </Button>
        </div>
      </header>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '320px 1fr',
          flex: 1,
          minHeight: 0,
        }}
      >
        {/* Left mint Brevo patient rail */}
        <aside
          style={{
            borderRight: '1px solid var(--vet-border)',
            background: 'var(--vet-sidebar-bg)',
            padding: 14,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            overflowY: 'auto',
          }}
        >
          <div className="vet-search-wrap" style={{ width: '100%' }}>
            <span className="vet-search-icon">
              <Search size={16} />
            </span>
            <input
              type="search"
              className="vet-input vet-search-input"
              placeholder="Hledat pacienta, UID, majitele…"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`vet-filter-pill ${categoryFilter === 'ALL' ? 'vet-filter-pill-active' : ''}`}
              onClick={() => setCategoryFilter('ALL')}
            >
              Vše ({patients.length})
            </button>
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                className={`vet-filter-pill ${categoryFilter === cat ? 'vet-filter-pill-active' : ''}`}
                onClick={() => setCategoryFilter(cat)}
              >
                {CATEGORY_SHORT_LABELS[cat]}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {filtered.length === 0 ? (
              <div style={{ fontSize: 14, color: 'var(--vet-text-muted)', padding: 12 }}>
                Žádný pacient neodpovídá filtru.
              </div>
            ) : (
              filtered.map((p) => {
                const active = selected?.id === p.id;
                const ownerName = clientMap.get(p.clientId)?.displayName ?? '';
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedId(p.id)}
                    style={{
                      textAlign: 'left',
                      padding: '12px 14px',
                      borderRadius: 14,
                      border: active
                        ? '1px solid var(--vet-brand-green)'
                        : '1px solid var(--vet-border-subtle)',
                      background: active ? 'var(--vet-sidebar-active)' : '#ffffff',
                      cursor: 'pointer',
                      fontFamily: 'inherit',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                        <SpeciesIcon category={p.category} species={p.speciesName} size={18} />
                        <strong style={{ fontSize: 15.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {p.name}
                        </strong>
                      </div>
                      <span className="tabular-nums" style={{ fontSize: 12, color: 'var(--vet-text-muted)' }}>
                        {p.uid}
                      </span>
                    </div>
                    <div style={{ fontSize: 13, color: 'var(--vet-text-muted)' }}>
                      {p.speciesName}
                      {ownerName ? ` · ${ownerName}` : ''}
                    </div>
                    {p.clinicalAlerts.length > 0 && (
                      <div style={{ marginTop: 2 }}>
                        <Badge tone="warning">Upozornění ({p.clinicalAlerts.length})</Badge>
                      </div>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right workspace */}
        <main
          style={{
            padding: '24px 28px 44px',
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: 18,
          }}
        >
          {syncNotice && (
            <Card tone="mint">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                <span style={{ fontWeight: 600, color: 'var(--vet-brand-green)' }}>{syncNotice}</span>
                <Button variant="tertiary" size="sm" onClick={() => setSyncNotice(null)}>
                  Skrýt
                </Button>
              </div>
            </Card>
          )}

          {selected ? (
            <>
              {/* Header (no circular avatars!) */}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  gap: 16,
                  flexWrap: 'wrap',
                }}
              >
                <div>
                  <h1 style={{ margin: 0, fontSize: 32, lineHeight: '40px', fontWeight: 600 }}>
                    {selected.name}
                  </h1>
                  <div style={{ fontSize: 14.5, color: 'var(--vet-text-muted)', marginTop: 4 }}>
                    {selected.speciesName}
                    {selected.breed ? ` · ${selected.breed}` : ''} ·{' '}
                    <span className="tabular-nums">{selected.uid}</span>
                    {selectedOwner ? ` · Majitel: ${selectedOwner.displayName}` : ''}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <Badge tone={selected.isFoodProducing ? 'warning' : 'neutral'}>
                    {selected.isFoodProducing ? 'Potravinové zvíře' : CATEGORY_LABELS[selected.category]}
                  </Badge>
                  {modules.M01 && activeTab !== 'soap' && (
                    <Button size="sm" onClick={() => setActiveTab('soap')}>
                      <Plus size={15} /> Zahájit vyšetření
                    </Button>
                  )}
                </div>
              </div>

              <UnderlineTabs
                activeId={activeTab}
                onChange={(id) => setActiveTab(id as TabletTabId)}
                tabs={[
                  { id: 'card', label: 'Karta pacienta' },
                  ...(modules.M01 ? [{ id: 'soap', label: 'Vyšetření (SOAP)' }] : []),
                  ...(modules.M01
                    ? [{ id: 'history', label: 'Historie', count: selectedVisits.length }]
                    : []),
                  ...(modules.M01
                    ? [{ id: 'photos', label: 'Fotodokumentace', count: photos.length }]
                    : []),
                  { id: 'consent', label: 'Souhlas a podpis' },
                  ...(modules.M04 ? [{ id: 'billing', label: 'Rychlý doklad' }] : []),
                ]}
              />

              {activeTab === 'card' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                  {selected.clinicalAlerts.length > 0 && (
                    <Card tone="cream" title="Klinická upozornění a alergie">
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        {selected.clinicalAlerts.map((a) => (
                          <Badge key={a.id} tone={a.severity === 'high' ? 'danger' : 'warning'}>
                            {a.detail ? `${a.label}: ${a.detail}` : a.label}
                          </Badge>
                        ))}
                      </div>
                    </Card>
                  )}

                  <PatientQrCard patient={selected} ownerName={selectedOwner?.displayName} />

                  <Card title="Taxonomie, identifikace a chov">
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                        gap: 16,
                      }}
                    >
                      <div>
                        <div style={{ fontSize: 13, color: 'var(--vet-text-muted)' }}>Kategorie</div>
                        <strong>{CATEGORY_LABELS[selected.category]}</strong>
                      </div>
                      <div>
                        <div style={{ fontSize: 13, color: 'var(--vet-text-muted)' }}>Vědecký název (ITIS)</div>
                        <strong>
                          {selected.latinName ?? '—'}{' '}
                          {selected.itisTsn ? `(TSN ${selected.itisTsn})` : ''}
                        </strong>
                      </div>
                      <div>
                        <div style={{ fontSize: 13, color: 'var(--vet-text-muted)' }}>Externí identifikátory</div>
                        <div>
                          {selected.externalIds.length > 0
                            ? selected.externalIds
                                .map((e) => `${formatExternalIdType(e.type)}: ${e.value}`)
                                .join(', ')
                            : 'Bez čipu / známky'}
                        </div>
                      </div>
                      <div>
                        <div style={{ fontSize: 13, color: 'var(--vet-text-muted)' }}>Chov / ustájení</div>
                        <div>
                          {applyCzechTypography(
                            selected.husbandryNotes?.replace(/<[^>]+>/g, ' ').trim() || 'Standardní chov'
                          )}
                        </div>
                      </div>
                    </div>
                  </Card>
                </div>
              )}

              {activeTab === 'soap' && modules.M01 && (
                <TabletSoapTab
                  key={selected.id}
                  patient={selected}
                  adviceTemplates={adviceTemplates}
                  batches={batches}
                  m03Enabled={modules.M03}
                  m04Enabled={modules.M04}
                  linkedContext={linkedSoapContext}
                  onConsumeLinkedContext={() => setLinkedSoapContext(null)}
                  onSaveVisit={handleSaveSoapVisit}
                  onNavigateTab={(tab) => setActiveTab(tab)}
                />
              )}

              {activeTab === 'history' && modules.M01 && (
                <Card title={`Klinická historie (${selectedVisits.length})`}>
                  {selectedVisits.length === 0 ? (
                    <div style={{ fontSize: 14.5, color: 'var(--vet-text-muted)' }}>
                      Tento pacient zatím nemá zaznamenané žádné návštěvy.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                      {selectedVisits.map((v) => (
                        <div
                          key={v.id}
                          style={{
                            padding: 14,
                            borderRadius: 14,
                            border: '1px solid var(--vet-border)',
                            background: '#ffffff',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 8,
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                            <strong style={{ fontSize: 15.5 }}>
                              {v.visitNumber} · {applyCzechTypography(v.diagnosisText)}
                            </strong>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <Badge tone={v.status === 'completed' ? 'success' : 'info'}>
                                {formatVisitStatus(v.status)}
                              </Badge>
                              <span className="tabular-nums" style={{ fontSize: 13, color: 'var(--vet-text-muted)' }}>
                                {formatDateCz(v.visitDate)}
                              </span>
                            </div>
                          </div>

                          {v.anamnesis && (
                            <div style={{ fontSize: 14 }}>
                              <strong>Anamnéza:</strong> {applyCzechTypography(v.anamnesis)}
                            </div>
                          )}
                          {v.clinicalFindings && (
                            <div style={{ fontSize: 14 }}>
                              <strong>Nález:</strong> {applyCzechTypography(v.clinicalFindings)}
                            </div>
                          )}
                          {v.therapySummary && (
                            <div style={{ fontSize: 14 }}>
                              <strong>Terapie:</strong> {applyCzechTypography(v.therapySummary)}
                            </div>
                          )}
                          {v.prescriptions.length > 0 && (
                            <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>
                              <strong>Léčiva:</strong>{' '}
                              {v.prescriptions
                                .map((rx) => `${rx.medicineName} (${rx.dosage}, ${rx.frequency})`)
                                .join(' · ')}
                            </div>
                          )}

                          <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: 4 }}>
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              onClick={() => {
                                setLinkedSoapContext({
                                  key: Date.now(),
                                  anamnesis: v.anamnesis
                                    ? `Navázáno z ${v.visitNumber} (${formatDateCz(v.visitDate)}): ${v.anamnesis}`
                                    : undefined,
                                  therapy: v.therapySummary
                                    ? `Předchozí terapie (${v.visitNumber}): ${v.therapySummary}`
                                    : undefined,
                                });
                                setActiveTab('soap');
                              }}
                            >
                              + Navázat do vyšetření
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              )}

              {activeTab === 'photos' && modules.M01 && (
                <Card
                  title={`Fotodokumentace pacienta (${photos.length})`}
                  subtitle="Přímé focení na tabletu nebo nahrání snímků se synchronizací do desktopu."
                >
                  <PatientPhotoGallery
                    photos={photos}
                    visits={selectedVisits}
                    captureMode
                    loading={loadingPhotos}
                    onUpload={handleUploadPhotos}
                    onDelete={handleDeletePhoto}
                  />
                </Card>
              )}

              {activeTab === 'consent' && (
                <TabletConsentTab
                  key={selected.id}
                  patient={selected}
                  defaultSignerName={selectedOwner?.displayName ?? ''}
                  m01Enabled={modules.M01}
                  onSaveSignatureToCard={handleSaveSignatureToCard}
                />
              )}

              {activeTab === 'billing' && modules.M04 && (
                <TabletBillingTab
                  key={selected.id}
                  patient={selected}
                  ownerName={selectedOwner?.displayName ?? 'Majitel'}
                  isVatPayer={Boolean(practice?.isVatPayer)}
                  catalog={catalog}
                  onCreateDocument={handleCreateDocument}
                />
              )}
            </>
          ) : (
            <Card>Vyberte pacienta ze seznamu vlevo.</Card>
          )}
        </main>
      </div>
    </div>
  );
};
