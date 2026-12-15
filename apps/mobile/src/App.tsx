import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  LogOut,
  PawPrint,
  QrCode,
  RefreshCw,
  Route as RouteIcon,
  Stethoscope,
  Truck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { DEFAULT_MODULE_FLAGS } from '@vet360/module-sdk';
import { DocumentPhotoIntakeDrawer } from '@vet360/module-m03';
import type {
  CalendarEvent,
  CatalogItem,
  Client,
  ClientType,
  LineItemInput,
  Location,
  Patient,
  PatientCategory,
  Practice,
  PracticeModuleFlags,
  SpeciesTaxonomyEntry,
  User,
  UskvblSpcDetail,
} from '@vet360/shared-domain';
import {
  clearVet360OfflineCache,
  createDefaultStorage,
  OutboxQueue,
  useOnlineStatus,
} from '@vet360/offline-sync';
import {
  ApiError,
  applyAppearancePreferences,
  Badge,
  Button,
  createApiClient,
  DictationProvider,
  loadAppearancePreferences,
  LoginCard,
  MobileShell,
  SlideoutDrawer,
  useActivityTracker,
} from '@vet360/ui';
import { AiCopilotSheet } from './AiCopilotSheet.js';
import { BillingAlertsTab } from './BillingAlertsTab.js';
import { getBatchStatus, todayIso } from './helpers.js';
import { PatientsTab } from './PatientsTab.js';
import { QuickCreateSheet } from './QuickCreateSheets.js';
import { ScannerSheet } from './ScannerSheet.js';
import { StockTab } from './StockTab.js';
import { TodayTab } from './TodayTab.js';
import type {
  AresLookupResponse,
  BillingSubTab,
  DraftPhotoAttachment,
  MobileAdviceTemplate,
  MobileBatch,
  MobileCacheSnapshot,
  MobileCopilotCalendarDraft,
  MobileCopilotMatchedResource,
  MobileCopilotResponse,
  MobileCopilotVisitPrefill,
  MobileDocument,
  MobileLedgerEntry,
  MobileOverdueReview,
  MobilePatientPhoto,
  MobileTabId,
  MobileVisit,
  QuickBillPrefill,
} from './types.js';
import { VisitTab } from './VisitTab.js';

const TOKEN_KEY = 'vet360_mobile_token';
const CACHE_KEY = 'vet360:mobile:cache';

export const App: React.FC = () => {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(TOKEN_KEY));

  useEffect(() => {
    applyAppearancePreferences(loadAppearancePreferences());
  }, []);
  const [user, setUser] = useState<User | null>(null);
  const [practice, setPractice] = useState<Practice | null>(null);
  const [modules, setModules] = useState<PracticeModuleFlags>(DEFAULT_MODULE_FLAGS);

  const [tab, setTab] = useState<MobileTabId>('today');
  const [billingSubTab, setBillingSubTab] = useState<BillingSubTab>('checkout');
  const [prefillVisitPatientId, setPrefillVisitPatientId] = useState<string | undefined>(undefined);
  const [prefillDispensePatientId, setPrefillDispensePatientId] = useState<string | undefined>(
    undefined
  );
  const [billPrefill, setBillPrefill] = useState<QuickBillPrefill | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [photoIntakeOpen, setPhotoIntakeOpen] = useState(false);
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const [quickCreateMode, setQuickCreateMode] = useState<'patient' | 'client'>('patient');
  const [quickCreateChipCode, setQuickCreateChipCode] = useState<string | undefined>(undefined);
  const [externalOpenPatientId, setExternalOpenPatientId] = useState<string | undefined>(undefined);
  const [externalStockSearch, setExternalStockSearch] = useState<string | undefined>(undefined);
  const [copilotOpen, setCopilotOpen] = useState(false);
  const [copilotContextPatient, setCopilotContextPatient] = useState<Patient | null>(null);
  const [copilotInitialPrompt, setCopilotInitialPrompt] = useState<string | undefined>(undefined);
  const [copilotPrefill, setCopilotPrefill] = useState<MobileCopilotVisitPrefill | null>(null);
  const [syncing, setSyncing] = useState(false);

  const [clients, setClients] = useState<Client[]>([]);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [calendar, setCalendar] = useState<CalendarEvent[]>([]);
  const [visits, setVisits] = useState<MobileVisit[]>([]);
  const [adviceTemplates, setAdviceTemplates] = useState<MobileAdviceTemplate[]>([]);
  const [overdueReviews, setOverdueReviews] = useState<MobileOverdueReview[]>([]);
  const [batches, setBatches] = useState<MobileBatch[]>([]);
  const [ledger, setLedger] = useState<MobileLedgerEntry[]>([]);
  const [documents, setDocuments] = useState<MobileDocument[]>([]);

  const online = useOnlineStatus();
  const offlineStorage = useMemo(() => createDefaultStorage(), []);
  const outbox = useMemo(() => new OutboxQueue(offlineStorage, 'mobile'), [offlineStorage]);
  const [pendingCount, setPendingCount] = useState(0);
  const flushingRef = useRef(false);

  const api = useMemo(
    () =>
      createApiClient({
        baseUrl: (import.meta as any).env?.VITE_API_URL,
        getToken: () => localStorage.getItem(TOKEN_KEY),
      }),
    []
  );

  const MOBILE_SECTION_LABELS: Record<MobileTabId, string> = {
    today: 'Dnes (Mobil)',
    patients: 'Pacienti (Mobil)',
    visit: 'Návštěva (Mobil)',
    stock: 'Auto & sklad (Mobil)',
    billing: 'Pokladna & hlídání (Mobil)',
  };

  useActivityTracker({
    api,
    enabled: Boolean(token && user),
    appSurface: 'mobile',
    section: MOBILE_SECTION_LABELS[tab] ?? tab,
  });

  // Enforce Brevo Design System & mobile bottom-sheet mode on mobile root
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', 'brevo');
    document.documentElement.setAttribute('data-vet-mobile', 'true');
    return () => {
      document.documentElement.removeAttribute('data-vet-mobile');
    };
  }, []);

  const hydrateFromCache = useCallback(async () => {
    const raw = await offlineStorage.getItem(CACHE_KEY);
    if (!raw) return;
    try {
      const snap = JSON.parse(raw) as MobileCacheSnapshot;
      if (snap.user) setUser(snap.user);
      if (snap.practice) setPractice(snap.practice);
      if (snap.modules) setModules(snap.modules);
      setClients(snap.clients ?? []);
      setPatients(snap.patients ?? []);
      setLocations(snap.locations ?? []);
      setCatalog(snap.catalog ?? []);
      setCalendar(snap.calendar ?? []);
      setVisits(snap.visits ?? []);
      setAdviceTemplates(snap.adviceTemplates ?? []);
      setOverdueReviews(snap.overdueReviews ?? []);
      setBatches(snap.batches ?? []);
      setLedger(snap.ledger ?? []);
      setDocuments(snap.documents ?? []);
    } catch {
      // ignore corrupted cache JSON
    }
  }, [offlineStorage]);

  const loadAll = useCallback(async () => {
    if (!token) return;
    try {
      const [me, modRes, cliRes, patRes, locRes, catRes, calRes] = await Promise.all([
        api.get<{ user: User; practice: Practice }>('/api/v1/auth/me'),
        api.get<{ modules: PracticeModuleFlags }>('/api/v1/modules'),
        api.get<{ clients: Client[] }>('/api/v1/clients'),
        api.get<{ patients: Patient[] }>('/api/v1/patients'),
        api.get<{ locations: Location[] }>('/api/v1/locations'),
        api.get<{ items: CatalogItem[] }>('/api/v1/catalog'),
        api.get<{ events: CalendarEvent[] }>('/api/v1/calendar'),
      ]);

      setUser(me.user);
      setPractice(me.practice);
      setModules(modRes.modules);
      setClients(cliRes.clients);
      setPatients(patRes.patients);
      setLocations(locRes.locations);
      setCatalog(catRes.items);
      setCalendar(calRes.events);

      let nextVisits: MobileVisit[] = [];
      let nextTemplates: MobileAdviceTemplate[] = [];
      let nextOverdue: MobileOverdueReview[] = [];
      let nextBatches: MobileBatch[] = [];
      let nextLedger: MobileLedgerEntry[] = [];
      let nextDocs: MobileDocument[] = [];

      const optionalCalls: Promise<void>[] = [];
      if (modRes.modules.M01) {
        optionalCalls.push(
          api.get<{ visits: MobileVisit[] }>('/api/v1/m01/visits').then((r) => {
            nextVisits = r.visits ?? [];
          }),
          api.get<{ templates: MobileAdviceTemplate[] }>('/api/v1/m01/advice-templates').then((r) => {
            nextTemplates = r.templates ?? [];
          }),
          api.get<{ overdue: MobileOverdueReview[] }>('/api/v1/m01/overdue-reviews').then((r) => {
            nextOverdue = r.overdue ?? [];
          })
        );
      }
      if (modRes.modules.M03) {
        optionalCalls.push(
          api.get<{ batches: MobileBatch[] }>('/api/v1/m03/batches').then((r) => {
            nextBatches = r.batches ?? [];
          }),
          api.get<{ entries: MobileLedgerEntry[] }>('/api/v1/m03/ledger').then((r) => {
            nextLedger = r.entries ?? [];
          })
        );
      }
      if (modRes.modules.M04) {
        optionalCalls.push(
          api.get<{ documents: MobileDocument[] }>('/api/v1/m04/documents').then((r) => {
            nextDocs = r.documents ?? [];
          })
        );
      }

      await Promise.all(optionalCalls);
      setVisits(nextVisits);
      setAdviceTemplates(nextTemplates);
      setOverdueReviews(nextOverdue);
      setBatches(nextBatches);
      setLedger(nextLedger);
      setDocuments(nextDocs);

      const snapshot: MobileCacheSnapshot = {
        user: me.user,
        practice: me.practice,
        modules: modRes.modules,
        clients: cliRes.clients,
        patients: patRes.patients,
        locations: locRes.locations,
        catalog: catRes.items,
        calendar: calRes.events,
        visits: nextVisits,
        adviceTemplates: nextTemplates,
        overdueReviews: nextOverdue,
        batches: nextBatches,
        ledger: nextLedger,
        documents: nextDocs,
        updatedAt: new Date().toISOString(),
      };
      await offlineStorage.setItem(CACHE_KEY, JSON.stringify(snapshot));
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        localStorage.removeItem(TOKEN_KEY);
        setToken(null);
        setUser(null);
        void clearVet360OfflineCache();
        return;
      }
      await hydrateFromCache();
    }
  }, [api, hydrateFromCache, offlineStorage, token]);

  const flushOutbox = useCallback(async () => {
    if (!online || !token || flushingRef.current) return;
    flushingRef.current = true;
    try {
      const queue = await outbox.list();
      setPendingCount(queue.length);
      if (queue.length === 0) return;

      const result = await outbox.flush(async (mutation) => {
        try {
          if (mutation.method === 'POST') {
            await api.post(mutation.path, mutation.body);
          } else if (mutation.method === 'PATCH') {
            await api.patch(mutation.path, mutation.body);
          } else if (mutation.method === 'DELETE') {
            await api.del(mutation.path);
          }
          return { ok: true, status: 200 };
        } catch (err) {
          if (err instanceof ApiError) {
            return { ok: false, status: err.status, error: err.message };
          }
          return {
            ok: false,
            status: 0,
            error: err instanceof Error ? err.message : 'Síťová chyba',
          };
        }
      });
      const remaining = await outbox.list();
      setPendingCount(remaining.length);
      if (result.syncedCount > 0) {
        await loadAll();
      }
    } finally {
      flushingRef.current = false;
    }
  }, [api, loadAll, online, outbox, token]);

  useEffect(() => {
    void hydrateFromCache();
  }, [hydrateFromCache]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (online) {
      void flushOutbox();
    } else {
      void outbox.list().then((items) => setPendingCount(items.length));
    }
  }, [online, flushOutbox, outbox]);

  const handleAiPolish = useCallback(
    async (text: string, fieldHint?: string) => {
      return api.post<{ text: string; source?: string }>('/api/v1/m11/polish-text', {
        text,
        fieldHint,
      });
    },
    [api]
  );

  const handleOpenCopilot = useCallback((ctxPatient?: Patient | null, prompt?: string) => {
    setCopilotContextPatient(ctxPatient ?? null);
    setCopilotInitialPrompt(prompt);
    setCopilotOpen(true);
  }, []);

  const handleActivatePaidAi = useCallback(async () => {
    const res = await api.patch<{ modules: PracticeModuleFlags }>('/api/v1/modules', {
      M11: true,
    });
    setModules(res.modules);
    await loadAll();
  }, [api, loadAll]);

  const handleAskCopilot = useCallback(
    async (input: {
      message: string;
      gpsLat?: number;
      gpsLng?: number;
      patientId?: string;
      clientId?: string;
    }): Promise<MobileCopilotResponse> => {
      return api.post<MobileCopilotResponse>('/api/v1/m11/copilot', input);
    },
    [api]
  );

  const handleSaveCopilotCalendarEvent = useCallback(
    async (draft: MobileCopilotCalendarDraft) => {
      await api.post('/api/v1/calendar', {
        layer: 'vet_work',
        eventKind: 'field_visit',
        title: draft.title,
        description: draft.description,
        startAt: draft.startAt,
        endAt: draft.endAt,
        clientId: draft.clientId,
        patientId: draft.patientId,
        address: draft.address,
        priority: draft.priority,
        includeInRoute: true,
      });
      await loadAll();
    },
    [api, loadAll]
  );

  const handleOpenCopilotResource = useCallback(
    (res: MobileCopilotMatchedResource) => {
      if (res.kind === 'document') {
        setBillingSubTab('checkout');
        setTab('billing');
        return;
      }
      const targetPatId =
        res.patientId ??
        (res.kind === 'patient' ? res.id : undefined) ??
        (res.clientId ? patients.find((p) => p.clientId === res.clientId)?.id : undefined);
      if (targetPatId) {
        setExternalOpenPatientId(targetPatId);
        setTab('patients');
      }
    },
    [patients]
  );

  const vanLocationIds = useMemo(
    () => new Set(locations.filter((l) => l.type === 'mobile_van').map((l) => l.id)),
    [locations]
  );
  const today = todayIso();

  const openedVanCount = useMemo(
    () =>
      batches.filter(
        (b) =>
          Boolean(b.openedAt) &&
          b.stockQty > 0 &&
          (vanLocationIds.size === 0 || vanLocationIds.has(b.locationId))
      ).length,
    [batches, vanLocationIds]
  );

  const calendarAlerts = useMemo(
    () =>
      calendar.filter(
        (ev) => ev.status === 'alert' || ev.layer === 'inventory_expiry' || ev.layer === 'legislation'
      ),
    [calendar]
  );

  const totalAlertsCount = useMemo(() => {
    const batchAlerts = batches.filter((b) => {
      if (b.stockQty <= 0) return false;
      const st = getBatchStatus(b, today);
      return st.isExpired || st.isExpiringSoon || st.isOpenedExpired || Boolean(b.openedAt);
    }).length;
    return batchAlerts + overdueReviews.length + calendarAlerts.length;
  }, [batches, calendarAlerts.length, overdueReviews.length, today]);

  const handleLoadPhotos = useCallback(
    async (patientId: string): Promise<MobilePatientPhoto[]> => {
      if (!modules.M01) return [];
      const res = await api.get<{ photos: MobilePatientPhoto[] }>(
        `/api/v1/m01/patients/${encodeURIComponent(patientId)}/photos`
      );
      return res.photos ?? [];
    },
    [api, modules.M01]
  );

  const handleUploadPhoto = useCallback(
    async (
      patientId: string,
      input: { caption: string; dataUrl: string; visitId?: string }
    ): Promise<MobilePatientPhoto | null> => {
      const path = `/api/v1/m01/patients/${encodeURIComponent(patientId)}/photos`;
      if (online) {
        const res = await api.post<{ photo: MobilePatientPhoto }>(path, input);
        return res.photo;
      }
      await outbox.enqueue({ method: 'POST', path, body: input });
      const q = await outbox.list();
      setPendingCount(q.length);
      return null;
    },
    [api, online, outbox]
  );

  const handleDeletePhoto = useCallback(
    async (photoId: string): Promise<void> => {
      await api.del(`/api/v1/m01/photos/${encodeURIComponent(photoId)}`);
    },
    [api]
  );

  const handleUploadVisitPhotos = useCallback(
    async (patientId: string, visitId: string | undefined, photos: DraftPhotoAttachment[]) => {
      for (const photo of photos) {
        await handleUploadPhoto(patientId, {
          caption: photo.caption.trim() || 'Fotografie z návštěvy',
          dataUrl: photo.dataUrl,
          visitId,
        });
      }
    },
    [handleUploadPhoto]
  );

  const handleLookupAres = useCallback(
    async (ico: string): Promise<AresLookupResponse> => {
      return api.get<AresLookupResponse>(`/api/v1/ares/${encodeURIComponent(ico)}`);
    },
    [api]
  );

  const handleSearchSpecies = useCallback(
    async (category: PatientCategory, q: string): Promise<SpeciesTaxonomyEntry[]> => {
      const params = new URLSearchParams({ category, q, limit: '25', includeOnline: q.trim().length >= 3 ? '1' : '0' });
      const res = await api.get<{ items: SpeciesTaxonomyEntry[] }>(`/api/v1/taxonomy/species?${params}`);
      return res.items ?? [];
    },
    [api]
  );

  const handleSearchBreeds = useCallback(
    async (speciesCode: string, q: string): Promise<string[]> => {
      const params = new URLSearchParams({ speciesCode, q, limit: '30' });
      const res = await api.get<{ items: string[] }>(`/api/v1/taxonomy/breeds?${params}`);
      return res.items ?? [];
    },
    [api]
  );

  const handleCreateClient = useCallback(
    async (payload: {
      type: ClientType;
      displayName: string;
      ico?: string;
      dic?: string;
      phone: string;
      email?: string;
      street: string;
      city: string;
      zip: string;
      arrivalNote?: string;
      gpsLat?: number;
      gpsLng?: number;
    }): Promise<Client> => {
      const res = await api.post<{ client: Client }>('/api/v1/clients', {
        type: payload.type,
        displayName: payload.displayName,
        ico: payload.ico,
        dic: payload.dic,
        phone: payload.phone,
        email: payload.email,
        billingAddress: {
          street: payload.street,
          city: payload.city,
          zip: payload.zip,
          country: 'CZ',
        },
        arrivalNote: payload.arrivalNote,
        gpsLat: payload.gpsLat,
        gpsLng: payload.gpsLng,
      });
      await loadAll();
      return res.client;
    },
    [api, loadAll]
  );

  const handleCreatePatient = useCallback(
    async (payload: {
      clientId: string;
      name: string;
      category: PatientCategory;
      speciesCode: string;
      speciesName: string;
      latinName?: string;
      breed?: string;
      sex: Patient['sex'];
      isFoodProducing: boolean;
      isGroup: boolean;
      animalCount: number;
      chipOrId?: string;
      alertLabel?: string;
    }): Promise<Patient> => {
      const res = await api.post<{ patient: Patient }>('/api/v1/patients', {
        clientId: payload.clientId,
        name: payload.name,
        category: payload.category,
        speciesCode: payload.speciesCode,
        speciesName: payload.speciesName,
        latinName: payload.latinName,
        breed: payload.breed,
        sex: payload.sex,
        isFoodProducing: payload.isFoodProducing,
        isGroup: payload.isGroup,
        animalCount: payload.animalCount,
        externalIds: payload.chipOrId
          ? [{ type: 'CHIP', value: payload.chipOrId }]
          : [],
        clinicalAlerts: payload.alertLabel
          ? [{ id: `al_${Date.now()}`, severity: 'medium', label: payload.alertLabel }]
          : [],
      });
      await loadAll();
      return res.patient;
    },
    [api, loadAll]
  );

  if (!token) {
    return (
      <LoginCard
        title="Vetivo Terén"
        subtitle="Mobilní aplikace pro výjezdního veterináře"
        onLogin={async (email, password) => {
          const res = await api.post<{ token: string; user: User }>('/api/v1/auth/login', {
            email,
            password,
          });
          localStorage.setItem(TOKEN_KEY, res.token);
          setToken(res.token);
          setUser(res.user);
        }}
      />
    );
  }

  const handleStartVisit = (patientId?: string) => {
    if (patientId) setPrefillVisitPatientId(patientId);
    setTab('visit');
  };

  const handleCreateCalendarNote = async (input: {
    clientId?: string;
    title: string;
    description?: string;
  }) => {
    const now = new Date();
    const end = new Date(now.getTime() + 30 * 60_000);
    const body = {
      layer: 'vet_work',
      eventKind: 'field_visit',
      clientId: input.clientId,
      title: input.title,
      description: input.description,
      startAt: now.toISOString(),
      endAt: end.toISOString(),
      includeInRoute: true,
    };

    if (online) {
      try {
        await api.post('/api/v1/calendar', body);
        await loadAll();
        return;
      } catch (err) {
        if (err instanceof ApiError && err.status >= 400 && err.status < 500) {
          throw err;
        }
      }
    }

    await outbox.enqueue({ method: 'POST', path: '/api/v1/calendar', body });
    const q = await outbox.list();
    setPendingCount(q.length);
  };

  const handleCompleteStop = async (eventId: string) => {
    const path = `/api/v1/calendar/${eventId}`;
    const body = { status: 'completed', isCompleted: true };
    if (online) {
      try {
        await api.patch(path, body);
        await loadAll();
        return;
      } catch (err) {
        if (err instanceof ApiError && err.status >= 400 && err.status < 500) {
          throw err;
        }
      }
    }
    await outbox.enqueue({ method: 'PATCH', path, body });
    setCalendar((prev) =>
      prev.map((ev) => (ev.id === eventId ? { ...ev, status: 'completed', isCompleted: true } : ev))
    );
    const q = await outbox.list();
    setPendingCount(q.length);
  };

  const handleSaveVisit = async (payload: {
    patientId: string;
    diagnosisText: string;
    anamnesis: string;
    clinicalFindings: string;
    therapySummary: string;
    clientInstructions: string;
    privateNotes: string;
    locationId?: string;
    prescriptions: Array<{
      medicineName: string;
      dosage: string;
      frequency: string;
      duration: string;
      batchId?: string;
      catalogItemId?: string;
      quantity?: number;
    }>;
  }) => {
    if (online) {
      const res = await api.post<{ visit: { id: string; visitNumber: string } }>(
        '/api/v1/m01/visits',
        payload
      );
      await loadAll();
      return { queued: false, visitId: res.visit.id, visitNumber: res.visit.visitNumber };
    }
    await outbox.enqueue({ method: 'POST', path: '/api/v1/m01/visits', body: payload });
    const q = await outbox.list();
    setPendingCount(q.length);
    return { queued: true };
  };

  const handleOpenBatch = async (
    batchId: string,
    openedAt: string,
    openedShelfLifeDays: number
  ) => {
    const path = `/api/v1/m03/batches/${batchId}`;
    const body = { openedAt, openedShelfLifeDays };
    if (online) {
      await api.patch(path, body);
      await loadAll();
      return;
    }
    await outbox.enqueue({ method: 'PATCH', path, body });
    setBatches((prev) =>
      prev.map((b) => (b.id === batchId ? { ...b, openedAt, openedShelfLifeDays } : b))
    );
    const q = await outbox.list();
    setPendingCount(q.length);
  };

  const handleDispenseBatch = async (input: {
    batchId: string;
    patientId: string;
    quantity: number;
  }) => {
    await api.post('/api/v1/m03/dispense', input);
    await loadAll();
  };

  const handleTransferBatch = async (input: {
    batchId: string;
    toLocationId: string;
    quantity: number;
    note?: string;
  }) => {
    await api.post('/api/v1/m03/transfer', input);
    await loadAll();
  };

  const handleWriteOffBatch = async (input: {
    batchId: string;
    quantity: number;
    reason: string;
    note?: string;
  }) => {
    await api.post('/api/v1/m03/write-off', input);
    await loadAll();
  };

  const handleLoadSpc = async (preparationId: string): Promise<UskvblSpcDetail> => {
    return api.get<UskvblSpcDetail>(
      `/api/v1/uskvbl/preparations/${encodeURIComponent(preparationId)}/spc`
    );
  };

  const handleCreateDocument = async (payload: {
    docType: 'receipt' | 'invoice';
    clientId: string;
    patientId?: string;
    visitId?: string;
    paymentMethod: 'cash' | 'card' | 'qr' | 'bank_transfer';
    items: LineItemInput[];
  }) => {
    const res = await api.post<{ document: MobileDocument }>('/api/v1/m04/documents', {
      ...payload,
      isContactPayment: payload.paymentMethod !== 'bank_transfer',
      eetMode: 'STANDARD',
      offline: !online,
    });
    await loadAll();
    return res.document;
  };

  return (
    <DictationProvider aiEnabled={Boolean(modules.M11)} onAiPolish={handleAiPolish}>
      <MobileShell
        online={online}
        pendingCount={pendingCount}
        onSync={flushOutbox}
        activeId={tab}
        primaryNavId="visit"
        onNavigate={(id) => setTab(id as MobileTabId)}
        navItems={[
          { id: 'today', label: 'Dnes', icon: <RouteIcon size={20} /> },
          { id: 'patients', label: 'Pacienti', icon: <PawPrint size={20} /> },
          { id: 'visit', label: 'Návštěva', icon: <Stethoscope size={20} /> },
          { id: 'stock', label: 'Auto', icon: <Truck size={20} />, badge: openedVanCount },
          { id: 'billing', label: 'Pokladna', icon: <QrCode size={20} />, badge: totalAlertsCount },
        ]}
      >
        {tab === 'today' && (
          <TodayTab
            calendar={calendar}
            clients={clients}
            patients={patients}
            openedVanCount={openedVanCount}
            alertsCount={totalAlertsCount}
            vetName={user?.fullName ?? 'Veterinář'}
            onStartVisit={(pId) => handleStartVisit(pId)}
            onCompleteStop={handleCompleteStop}
            onCreateNote={handleCreateCalendarNote}
            onOpenStock={() => setTab('stock')}
            onOpenAlerts={() => {
              setBillingSubTab('alerts');
              setTab('billing');
            }}
            onOpenScanner={() => setScannerOpen(true)}
            onOpenAccount={() => setAccountOpen(true)}
            onOpenAi={handleOpenCopilot}
          />
        )}

        {tab === 'patients' && (
          <PatientsTab
            patients={patients}
            clients={clients}
            visits={visits}
            ledger={ledger}
            overdueReviews={overdueReviews}
            externalOpenPatientId={externalOpenPatientId}
            onClearExternalOpenPatient={() => setExternalOpenPatientId(undefined)}
            onOpenAi={(pat) => handleOpenCopilot(pat)}
            onOpenScanner={() => setScannerOpen(true)}
            onOpenQuickCreate={() => {
              setQuickCreateMode('patient');
              setQuickCreateChipCode(undefined);
              setQuickCreateOpen(true);
            }}
            onLoadPhotos={handleLoadPhotos}
            onUploadPhoto={handleUploadPhoto}
            onDeletePhoto={handleDeletePhoto}
            onStartVisit={(pId) => handleStartVisit(pId)}
            onDispenseForPatient={(pId) => {
              setPrefillDispensePatientId(pId);
              setTab('stock');
            }}
            onBillPatient={(cId, pId) => {
              setBillPrefill({ clientId: cId, patientId: pId });
              setBillingSubTab('checkout');
              setTab('billing');
            }}
          />
        )}

        {tab === 'visit' && (
          <VisitTab
            patients={patients}
            clients={clients}
            batches={batches}
            locations={locations}
            catalog={catalog}
            adviceTemplates={adviceTemplates}
            visits={visits}
            ledger={ledger}
            overdueReviews={overdueReviews}
            aiEnabled={Boolean(modules.M11)}
            prefillPatientId={prefillVisitPatientId}
            copilotPrefill={copilotPrefill}
            onConsumeCopilotPrefill={() => setCopilotPrefill(null)}
            onOpenAi={(pat) => handleOpenCopilot(pat)}
            onSaveVisit={handleSaveVisit}
            onUploadVisitPhotos={handleUploadVisitPhotos}
            onProceedToBilling={(prefill) => {
              setBillPrefill(prefill);
              setBillingSubTab('checkout');
              setTab('billing');
            }}
          />
        )}

        {tab === 'stock' && (
          <StockTab
            batches={batches}
            locations={locations}
            patients={patients}
            prefillDispensePatientId={prefillDispensePatientId}
            externalSearch={externalStockSearch}
            onClearExternalSearch={() => setExternalStockSearch(undefined)}
            onOpenAi={() => handleOpenCopilot(null)}
            onOpenScanner={() => setScannerOpen(true)}
            onOpenPhotoIntake={() => setPhotoIntakeOpen(true)}
            onOpenBatch={handleOpenBatch}
            onDispenseBatch={handleDispenseBatch}
            onTransferBatch={handleTransferBatch}
            onWriteOffBatch={handleWriteOffBatch}
            onLoadSpc={handleLoadSpc}
          />
        )}

        {tab === 'billing' && (
          <BillingAlertsTab
            subTab={billingSubTab}
            onSubTabChange={setBillingSubTab}
            practice={practice}
            clients={clients}
            patients={patients}
            catalog={catalog}
            documents={documents}
            batches={batches}
            overdueReviews={overdueReviews}
            calendarAlerts={calendarAlerts}
            prefill={billPrefill}
            onConsumePrefill={() => setBillPrefill(null)}
            onCreateDocument={handleCreateDocument}
            onStartVisit={(pId) => handleStartVisit(pId)}
            onJumpToStock={() => setTab('stock')}
            onOpenAi={() => handleOpenCopilot(null)}
            onSendDocumentEmail={(docId, toEmail) =>
              api.post<{ ok: boolean; message?: string }>(`/api/v1/m04/documents/${docId}/send-email`, {
                toEmail,
              })
            }
          />
        )}
      </MobileShell>

      {/* Account & Offline Sync Bottom Sheet */}
      <SlideoutDrawer
        open={accountOpen}
        onClose={() => setAccountOpen(false)}
        eyebrow="Mobilní aplikace"
        title="Účet & synchronizace"
        width={430}
        footer={
          <Button
            variant="danger"
            style={{ width: '100%', minHeight: 46, borderRadius: 16 }}
            onClick={async () => {
              setAccountOpen(false);
              try {
                await api.post('/api/v1/auth/logout', {});
              } catch {
                // ignore logout network errors
              }
              localStorage.removeItem(TOKEN_KEY);
              setToken(null);
              setUser(null);
              void clearVet360OfflineCache();
            }}
          >
            <LogOut size={16} />
            Odhlásit se
          </Button>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="vet-app-surface" style={{ gap: 6 }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--vet-text-muted)', textTransform: 'uppercase' }}>
              Přihlášený veterinář
            </div>
            <strong style={{ fontSize: 17 }}>{user?.fullName ?? 'Veterinární lékař'}</strong>
            {user?.email && (
              <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>{user.email}</div>
            )}
            {practice && (
              <div style={{ fontSize: 13.5, color: 'var(--vet-text)' }}>{practice.name}</div>
            )}
          </div>

          <div
            className="vet-app-surface"
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              {online ? <Wifi size={18} color="#0b996f" /> : <WifiOff size={18} color="#d97706" />}
              <div>
                <div style={{ fontSize: 14.5, fontWeight: 600 }}>
                  {online ? 'Připojeno ke cloudu' : 'Offline režim'}
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>
                  {pendingCount > 0
                    ? `${pendingCount} čeká na odeslání`
                    : 'Všechna data jsou synchronizovaná'}
                </div>
              </div>
            </div>
            <Badge tone={online ? 'success' : 'warning'}>{online ? 'Online' : 'Offline'}</Badge>
          </div>

          <Button
            variant="secondary"
            disabled={!online || syncing}
            style={{ minHeight: 46, borderRadius: 16 }}
            onClick={async () => {
              setSyncing(true);
              try {
                await flushOutbox();
                await loadAll();
              } finally {
                setSyncing(false);
              }
            }}
          >
            <RefreshCw size={16} />
            {syncing ? 'Synchronizuji…' : 'Aktualizovat data ze serveru'}
          </Button>

          <Button
            variant="tertiary"
            style={{ minHeight: 46, borderRadius: 16 }}
            onClick={() => {
              window.location.href = '/?view=desktop';
            }}
          >
            Přepnout na plnou verzi (počítač)
          </Button>
        </div>
      </SlideoutDrawer>

      {/* Camera Invoice / Delivery Note Photo Intake */}
      <DocumentPhotoIntakeDrawer
        open={photoIntakeOpen}
        onClose={() => setPhotoIntakeOpen(false)}
        api={api}
        locations={locations}
        clients={clients}
        onCommitted={async () => {
          await loadAll();
        }}
      />

      {/* Camera QR & Barcode Scanner Sheet */}
      <ScannerSheet
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        patients={patients}
        batches={batches}
        locations={locations}
        onFoundPatient={(patient) => {
          setExternalOpenPatientId(patient.id);
          setTab('patients');
        }}
        onFoundBatch={(batch) => {
          setExternalStockSearch(batch.batchNumber);
          setTab('stock');
        }}
        onCreatePatientWithCode={(code) => {
          setQuickCreateMode('patient');
          setQuickCreateChipCode(code);
          setQuickCreateOpen(true);
        }}
      />

      {/* Quick Field Client & Patient Registration Sheet */}
      <QuickCreateSheet
        open={quickCreateOpen}
        initialMode={quickCreateMode}
        prefillChipCode={quickCreateChipCode}
        clients={clients}
        onClose={() => setQuickCreateOpen(false)}
        onLookupAres={handleLookupAres}
        onSearchSpecies={handleSearchSpecies}
        onSearchBreeds={handleSearchBreeds}
        onCreateClient={handleCreateClient}
        onCreatePatient={handleCreatePatient}
        onCreatedPatient={(created) => {
          setExternalOpenPatientId(created.id);
          setTab('patients');
        }}
      />

      {/* Paid M11 AI Field Copilot Sheet */}
      <AiCopilotSheet
        open={copilotOpen}
        onClose={() => setCopilotOpen(false)}
        aiEnabled={Boolean(modules.M11)}
        isAdmin={user?.role === 'vet_admin' || user?.role === 'superadmin'}
        contextPatient={copilotContextPatient}
        contextPrompt={copilotInitialPrompt}
        onActivatePaidAi={handleActivatePaidAi}
        onAskCopilot={handleAskCopilot}
        onApplyVisitPrefill={(prefill) => {
          setCopilotPrefill(prefill);
          if (prefill.patientId) setPrefillVisitPatientId(prefill.patientId);
          setTab('visit');
        }}
        onSaveCalendarEvent={handleSaveCopilotCalendarEvent}
        onOpenResource={handleOpenCopilotResource}
      />
    </DictationProvider>
  );
};
