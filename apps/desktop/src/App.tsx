import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  BedDouble,
  BellRing,
  BookOpen,
  Building2,
  Calendar,
  FileSpreadsheet,
  FlaskConical,
  Globe,
  HelpCircle,
  Home,
  Package,
  PackageCheck,
  PawPrint,
  Plus,
  Receipt,
  Route,
  Settings,
  ShieldAlert,
  Sparkles,
  Stethoscope,
  Tag,
  Users,
  UsersRound,
} from 'lucide-react';
import {
  applyCzechTypography,
  CATEGORY_LABELS,
  CATEGORY_SHORT_LABELS,
  getSpeciesByCategory,
  toCzechVocative,
  type CalendarEvent,
  type CatalogItem,
  type Client,
  type ClientType,
  type ExternalIdType,
  type ModuleId,
  type Patient,
  type PatientCategory,
  type Practice,
  type PracticeModuleFlags,
  type SpeciesTaxonomyEntry,
  type User,
} from '@vet360/shared-domain';
import { DEFAULT_MODULE_FLAGS } from '@vet360/module-sdk';
import { VisitsWorkspace } from '@vet360/module-m01';
import { CalendarRoutesWorkspace } from '@vet360/module-m02';
import { InventoryWorkspace } from '@vet360/module-m03';
import { BillingWorkspace } from '@vet360/module-m04';
import { AiAssistantWorkspace } from '@vet360/module-m11';
import { clearVet360OfflineCache, OutboxQueue, useOnlineStatus } from '@vet360/offline-sync';
import {
  applyAppearancePreferences,
  AutocompleteInput,
  Badge,
  Button,
  Card,
  createApiClient,
  DataTable,
  DictationProvider,
  Field,
  formatCalendarLayer,
  formatClientType,
  formatPluralCz,
  formatPriority,
  Input,
  loadAppearancePreferences,
  LoginCard,
  PageHeader,
  Select,
  SidebarLayout,
  SlideoutDrawer,
  StatCard,
  Switch,
  Textarea,
  UnderlineTabs,
  useActivityTracker,
  ViewModeSwitcher,
  type NavItem,
  type VetTheme,
} from '@vet360/ui';
import { CatalogWorkspace } from './CatalogWorkspace.js';
import { ListsWorkspace } from './ListsWorkspace.js';
import { OptionalModuleWorkspace } from './OptionalModuleWorkspace.js';
import { ClientCsvImportDrawer } from './ClientCsvImportDrawer.js';
import { ClientFormDrawer } from './ClientFormDrawer.js';
import { ClientProfilePage } from './ClientProfilePage.js';
import { HelpCenterPage } from './HelpCenterPage.js';
import { PatientProfilePage } from './PatientProfilePage.js';
import { SettingsPage } from './SettingsPage.js';

const MODULE_DESCRIPTIONS: Record<ModuleId, { name: string; desc: string }> = {
  M01: { name: 'Klinická dokumentace a návštěvy', desc: 'SOAP záznam, případy, dávkování a hlídání kontrol' },
  M02: { name: 'Kalendáře, rezervace a trasy', desc: 'Kalendáře praxe a pacientů, blokace, schvalování a trasy na mapě' },
  M03: { name: 'Sklad léčiv, šarže a Auto', desc: 'Hlavní sklad + auto, expirace, ochranné lhůty, léková kniha' },
  M04: { name: 'Účtenky, faktury, EET 2.0 a banka', desc: 'Doklady, SPAYD QR, EET 2.0, párování plateb' },
  M05: { name: 'Zásilkový výdej léčiv', desc: 'Expedice balíků, ÚSKVBL filtr výdeje, dopravci' },
  M06: { name: 'SMS / E-mail a připomínky', desc: 'Automatické připomínky očkování a lhůt' },
  M07: { name: 'Klientský portál pro majitele', desc: 'Samostatný web pro majitele pacientů' },
  M08: { name: 'Laboratorní integrace', desc: 'Žádanky a výsledky z laboratoří' },
  M09: { name: 'Registry ČR (CEP, ÚEHz, CITES)', desc: 'Konektory a exporty pro státní registry' },
  M10: { name: 'Hospitalizace', desc: 'Boxy/klece a hodinový medikační plán' },
  M11: {
    name: 'AI asistent a hlasové diktování',
    desc: 'Volitelný rozšiřující modul: hlasový zápis návštěvy, GPS kontext pacienta, kalendář a klinické souhrny.',
  },
  M12: { name: 'Ekonomika a přehledy praxe', desc: 'Rentabilita výjezdů a spotřeba léčiv' },
  M13: { name: 'Tým, zaměstnanci a směny', desc: 'Více lékařů, vlastní auta, zastupování' },
};

const TOKEN_KEY = 'vet360_desktop_token';
const THEME_KEY = 'vet360_theme';

export const App: React.FC = () => {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(TOKEN_KEY));
  const [theme] = useState<VetTheme>('brevo');
  const [user, setUser] = useState<User | null>(null);
  const [practice, setPractice] = useState<Practice | null>(null);
  const [modules, setModules] = useState<PracticeModuleFlags>(DEFAULT_MODULE_FLAGS);

  const [tab, setTab] = useState<string>('dashboard');
  const DESKTOP_SECTION_LABELS: Record<string, string> = {
    dashboard: 'Přehled dne',
    clients: 'Klienti',
    patients: 'Pacienti',
    m01: 'Návštěvy',
    m02: 'Kalendář',
    'm02-routes': 'Plánování cesty',
    m03: 'Sklad léčiv',
    m04: 'Doklady & EET',
    m05: 'Zásilkový výdej',
    m06: 'SMS & připomínky',
    m07: 'Klientský portál',
    m08: 'Laboratoře',
    m09: 'Registry ČR',
    m10: 'Hospitalizace',
    m11: 'AI asistent',
    m12: 'Ekonomika',
    m13: 'Tým a směny',
    catalog: 'Ceníky',
    lists: 'Seznamy ÚSKVBL',
    help: 'Nápověda',
    settings: 'Nastavení',
  };
  const [openNewVisitNonce, setOpenNewVisitNonce] = useState(0);
  const [clients, setClients] = useState<Client[]>([]);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [calendar, setCalendar] = useState<CalendarEvent[]>([]);
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null);
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);
  const [clientsViewMode, setClientsViewMode] = useState<'list' | 'cards'>('list');
  const [patientsViewMode, setPatientsViewMode] = useState<'list' | 'cards'>('list');
  const [prefillPatientClientId, setPrefillPatientClientId] = useState<string | undefined>(
    undefined
  );

  const [clientSearch, setClientSearch] = useState('');
  const [clientTypeFilter, setClientTypeFilter] = useState<'ALL' | ClientType>('ALL');
  const [patientSearch, setPatientSearch] = useState('');
  const [patientCategoryFilter, setPatientCategoryFilter] = useState<'ALL' | PatientCategory>('ALL');
  const [clientDrawerOpen, setClientDrawerOpen] = useState(false);
  const [csvImportOpen, setCsvImportOpen] = useState(false);
  const [csvNotice, setCsvNotice] = useState<string | null>(null);
  const [patientDrawerOpen, setPatientDrawerOpen] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);

  const online = useOnlineStatus();
  const outbox = useMemo(() => new OutboxQueue(undefined, 'desktop'), []);

  const api = useMemo(
    () =>
      createApiClient({
        baseUrl: (import.meta as any).env?.VITE_API_URL,
        getToken: () => token,
      }),
    [token]
  );

  useActivityTracker({
    api,
    enabled: Boolean(token && user),
    appSurface: 'desktop',
    section: DESKTOP_SECTION_LABELS[tab] ?? tab,
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', 'brevo');
    localStorage.setItem(THEME_KEY, 'brevo');
  }, []);

  useEffect(() => {
    applyAppearancePreferences(loadAppearancePreferences());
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

      const [cRes, pRes, catRes, calRes] = await Promise.all([
        api.get<{ clients: Client[] }>('/api/v1/clients'),
        api.get<{ patients: Patient[] }>('/api/v1/patients'),
        api.get<{ items: CatalogItem[] }>('/api/v1/catalog'),
        api.get<{ events: CalendarEvent[] }>('/api/v1/calendar'),
      ]);
      setClients(cRes.clients);
      setPatients(pRes.patients);
      setCatalog(catRes.items);
      setCalendar(calRes.events);
    } catch {
      localStorage.removeItem(TOKEN_KEY);
      setToken(null);
      setUser(null);
      void clearVet360OfflineCache();
    }
    const q = await outbox.list();
    setPendingCount(q.length);
  }, [api, outbox, token]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleLogin = async (email: string, password: string) => {
    const res = await api.post<{ token: string }>('/api/v1/auth/login', {
      email,
      password,
      deviceLabel: 'desktop-web',
    });
    localStorage.setItem(TOKEN_KEY, res.token);
    setToken(res.token);
  };

  const handleLogout = async () => {
    try {
      await api.post('/api/v1/auth/logout', {});
    } catch {
      // ignore offline
    }
    localStorage.removeItem(TOKEN_KEY);
    setToken(null);
    setUser(null);
    void clearVet360OfflineCache();
  };

  const handleToggleModule = async (id: ModuleId) => {
    const next = !modules[id];
    const res = await api.patch<{ modules: PracticeModuleFlags }>('/api/v1/modules', {
      [id]: next,
    });
    setModules(res.modules);
  };

  const downloadCsv = (filename: string, headers: string[], dataRows: Array<Array<string | number>>) => {
    const escapeCell = (v: string | number) => {
      const raw = String(v ?? '');
      const safe = /^[=@\t\r]/.test(raw) || (/^[+-]/.test(raw) && !/^\+\d/.test(raw)) ? `'${raw}` : raw;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const csv = [headers.map(escapeCell).join(';'), ...dataRows.map((r) => r.map(escapeCell).join(';'))].join('\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadBackup = async (kind: 'json' | 'html') => {
    const res = await api.get<{ payload: unknown; prohlizecHtml: string }>('/api/v1/backup/export');
    const content =
      kind === 'html' ? res.prohlizecHtml : JSON.stringify(res.payload, null, 2);
    const mime = kind === 'html' ? 'text/html;charset=utf-8' : 'application/json;charset=utf-8';
    const filename =
      kind === 'html' ? 'prohlizec.html' : `vet360-zaloha-${new Date().toISOString().slice(0, 10)}.json`;
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSync = async () => {
    await outbox.flush(async (mut) => {
      try {
        if (mut.method === 'POST') await api.post(mut.path, mut.body);
        return { ok: true, status: 200 };
      } catch (err: any) {
        return { ok: false, status: err?.status ?? 500, error: err?.message };
      }
    });
    await loadData();
  };

  if (!token || !user) {
    return (
      <LoginCard
        title="Vítejte ve Vetivu"
        subtitle="Přihlášení do veterinární praxe"
        onLogin={handleLogin}
      />
    );
  }

  const navItems: NavItem[] = [
    { id: 'dashboard', label: 'Přehled dne', icon: <Home size={19} strokeWidth={1.6} /> },
    { id: 'clients', label: 'Klienti', badge: clients.length, icon: <Users size={19} strokeWidth={1.6} /> },
    { id: 'patients', label: 'Pacienti', badge: patients.length, icon: <PawPrint size={19} strokeWidth={1.6} /> },
    ...(modules.M01
      ? [{ id: 'm01', label: 'Návštěvy', icon: <Stethoscope size={19} strokeWidth={1.6} /> }]
      : []),
    ...(modules.M02
      ? [
          { id: 'm02', label: 'Kalendář', icon: <Calendar size={19} strokeWidth={1.6} /> },
          { id: 'm02-routes', label: 'Plánování cesty', icon: <Route size={19} strokeWidth={1.6} /> },
        ]
      : []),
    ...(modules.M03
      ? [{ id: 'm03', label: 'Sklad léčiv', icon: <Package size={19} strokeWidth={1.6} /> }]
      : []),
    ...(modules.M04
      ? [{ id: 'm04', label: 'Doklady & EET', icon: <Receipt size={19} strokeWidth={1.6} /> }]
      : []),
    ...(modules.M05
      ? [{ id: 'm05', label: 'Zásilkový výdej', icon: <PackageCheck size={19} strokeWidth={1.6} /> }]
      : []),
    ...(modules.M06
      ? [{ id: 'm06', label: 'SMS & připomínky', icon: <BellRing size={19} strokeWidth={1.6} /> }]
      : []),
    ...(modules.M07
      ? [{ id: 'm07', label: 'Klientský portál', icon: <Globe size={19} strokeWidth={1.6} /> }]
      : []),
    ...(modules.M08
      ? [{ id: 'm08', label: 'Laboratoře', icon: <FlaskConical size={19} strokeWidth={1.6} /> }]
      : []),
    ...(modules.M09
      ? [{ id: 'm09', label: 'Registry ČR', icon: <Building2 size={19} strokeWidth={1.6} /> }]
      : []),
    ...(modules.M10
      ? [{ id: 'm10', label: 'Hospitalizace', icon: <BedDouble size={19} strokeWidth={1.6} /> }]
      : []),
    ...(modules.M11
      ? [{ id: 'm11', label: 'AI asistent', icon: <Sparkles size={19} strokeWidth={1.6} /> }]
      : []),
    ...(modules.M12
      ? [{ id: 'm12', label: 'Ekonomika', icon: <BarChart3 size={19} strokeWidth={1.6} /> }]
      : []),
    ...(modules.M13
      ? [{ id: 'm13', label: 'Tým a směny', icon: <UsersRound size={19} strokeWidth={1.6} /> }]
      : []),
    { id: 'catalog', label: 'Ceníky', icon: <Tag size={19} strokeWidth={1.6} /> },
    { id: 'lists', label: 'Seznamy', icon: <BookOpen size={19} strokeWidth={1.6} /> },
    {
      id: 'help',
      label: 'Nápověda',
      icon: <HelpCircle size={19} strokeWidth={1.6} />,
      section: 'bottom',
    },
    {
      id: 'settings',
      label: 'Nastavení',
      icon: <Settings size={19} strokeWidth={1.6} />,
      section: 'bottom',
    },
  ];

  const clientMap = new Map(clients.map((c) => [c.id, c]));
  const alertsCount = calendar.filter((e) => e.status === 'alert').length;
  const activeModulesCount = Object.values(modules).filter(Boolean).length;

  const resolveEventPatients = (ev: CalendarEvent): Patient[] => {
    const matched: Patient[] = [];
    const seen = new Set<string>();
    if (ev.patientId) {
      const direct = patients.find((p) => p.id === ev.patientId);
      if (direct) {
        matched.push(direct);
        seen.add(direct.id);
      }
    }
    const isAnimalLayer =
      ev.layer === 'vet_work' || ev.layer === 'client_portal' || ev.layer === 'patient_timeline';
    if (ev.clientId || isAnimalLayer) {
      const norm = (v: string) =>
        v
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '');
      const titleNorm = norm(ev.title);
      const candidates = ev.clientId
        ? patients.filter((p) => p.clientId === ev.clientId)
        : patients;
      for (const p of candidates) {
        if (seen.has(p.id)) continue;
        const nameNorm = norm(p.name).trim();
        if (nameNorm.length < 2) continue;
        const escaped = nameNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp(`(^|[^a-z0-9])${escaped}($|[^a-z0-9])`);
        if (re.test(titleNorm)) {
          matched.push(p);
          seen.add(p.id);
        }
      }
    }
    return matched;
  };

  const filteredClients = clients.filter((c) => {
    if (clientTypeFilter !== 'ALL' && c.type !== clientTypeFilter) return false;
    if (!clientSearch.trim()) return true;
    const q = clientSearch.toLowerCase();
    return (
      c.displayName.toLowerCase().includes(q) ||
      c.billingAddress.city.toLowerCase().includes(q) ||
      c.phone.toLowerCase().includes(q) ||
      (c.ico ?? '').includes(q)
    );
  });

  const filteredPatients = patients.filter((p) => {
    if (patientCategoryFilter !== 'ALL' && p.category !== patientCategoryFilter) return false;
    if (!patientSearch.trim()) return true;
    const q = patientSearch.toLowerCase();
    const owner = clientMap.get(p.clientId)?.displayName.toLowerCase() ?? '';
    return (
      p.name.toLowerCase().includes(q) ||
      p.uid.toLowerCase().includes(q) ||
      p.speciesName.toLowerCase().includes(q) ||
      owner.includes(q)
    );
  });

  return (
    <DictationProvider
      aiEnabled={Boolean(modules.M11)}
      onAiPolish={async (text, fieldLabel) => {
        const res = await api.post<{ polishedText: string; source?: string }>(
          '/api/v1/m11/polish-text',
          { text, fieldLabel }
        );
        return { text: res.polishedText, source: res.source };
      }}
    >
    <SidebarLayout
      appTitle="Vetivo"
      practiceName={practice?.name ?? 'Veterinární praxe'}
      userName={user.fullName}
      navItems={navItems}
      activeId={tab}
      onNavigate={(nextTab) => {
        setTab(nextTab);
        setSelectedPatient(null);
        setSelectedClient(null);
      }}
      theme={theme}
      onThemeChange={() => {}}
      online={online}
      pendingCount={pendingCount}
      onSync={handleSync}
      onLogout={handleLogout}
      forceCollapsed={tab === 'settings' || tab === 'm02' || tab === 'm02-routes'}
      flushContent={tab === 'settings' || tab === 'm02' || tab === 'm02-routes'}
    >
      {tab === 'dashboard' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
          <PageHeader
            title={`Dobrý den, ${toCzechVocative(user.fullName) || user.fullName}`}
            subtitle={
              <>
                {applyCzechTypography('Aktivní přehled veterinární praxe. ')}
                <button
                  type="button"
                  onClick={() => setTab(modules.M02 ? 'm02' : 'dashboard')}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    font: 'inherit',
                    color: 'var(--vet-iris)',
                    fontWeight: 500,
                    textDecoration: 'underline',
                    textUnderlineOffset: 3,
                    cursor: 'pointer',
                  }}
                >
                  Dnešní kalendář
                </button>
                {', '}
                <button
                  type="button"
                  onClick={() => setTab(modules.M03 ? 'm03' : modules.M02 ? 'm02' : 'dashboard')}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    font: 'inherit',
                    color: 'var(--vet-iris)',
                    fontWeight: 500,
                    textDecoration: 'underline',
                    textUnderlineOffset: 3,
                    cursor: 'pointer',
                  }}
                >
                  hlídání lhůt
                </button>
                {applyCzechTypography(' a ')}
                <button
                  type="button"
                  onClick={() => {
                    if (modules.M01) {
                      setTab('m01');
                      setOpenNewVisitNonce((n) => n + 1);
                    } else {
                      setClientDrawerOpen(true);
                    }
                  }}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    font: 'inherit',
                    color: 'var(--vet-iris)',
                    fontWeight: 500,
                    textDecoration: 'underline',
                    textUnderlineOffset: 3,
                    cursor: 'pointer',
                  }}
                >
                  rychlé akce
                </button>
                {'.'}
              </>
            }
            actions={
              <>
                {modules.M02 && (
                  <Button variant="secondary" onClick={() => setTab('m02')}>
                    <Calendar size={16} /> Otevřít kalendář
                  </Button>
                )}
                {modules.M01 && (
                  <Button
                    onClick={() => {
                      setTab('m01');
                      setOpenNewVisitNonce((n) => n + 1);
                    }}
                  >
                    <Plus size={16} /> Nová návštěva
                  </Button>
                )}
              </>
            }
          />

          {alertsCount > 0 && (
            <Card tone="cream">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 16,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                  <div
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: 12,
                      background: 'var(--vet-warning-soft)',
                      color: 'var(--vet-warning)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <ShieldAlert size={20} />
                  </div>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 15 }}>
                      {applyCzechTypography(
                        `Dnes máte ${
                          alertsCount === 1
                            ? '1 aktivní hlídací upozornění'
                            : alertsCount >= 2 && alertsCount <= 4
                              ? `${alertsCount} aktivní hlídací upozornění`
                              : `${alertsCount} aktivních hlídacích upozornění`
                        } (expirace šarží, ochranné lhůty, STK).`
                      )}
                    </div>
                    <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)', marginTop: 2 }}>
                      Všechny vrstvy jsou sloučené v přehledu níže a připravené k vyřízení.
                    </div>
                  </div>
                </div>
                {modules.M02 && (
                  <Button variant="tertiary" onClick={() => setTab('m02')}>
                    Zobrazit detail <ArrowRight size={15} />
                  </Button>
                )}
              </div>
            </Card>
          )}

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
              gap: 20,
            }}
          >
            <StatCard
              label="Klienti a farmy"
              value={clients.length}
              hint="Jednotlivci, stáje i zemědělská hospodářství"
              icon={<Users size={17} />}
              onClick={() => setTab('clients')}
            />
            <StatCard
              label="Kartotéka pacientů"
              value={patients.length}
              hint="Individuální karty s QR kódem a skupinové chovy"
              icon={<PawPrint size={17} />}
              onClick={() => setTab('patients')}
            />
            <StatCard
              label="Hlídání dne"
              value={alertsCount}
              hint="Expirace léčiv, lhůty masa/mléka a legislativa"
              icon={<Calendar size={17} />}
              onClick={() => setTab('m02')}
            />
            <StatCard
              label="Aktivní moduly"
              value={`${activeModulesCount} / 13`}
              hint="Přizpůsobitelná stavebnice praxe"
              icon={<Settings size={17} />}
              onClick={() => setTab('settings')}
            />
          </div>

          <section>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 14,
              }}
            >
              <h2 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 600 }}>
                Události a hlídání dne
              </h2>
              {modules.M02 && (
                <Button variant="tertiary" size="sm" onClick={() => setTab('m02')}>
                  Celý kalendář <ArrowRight size={14} />
                </Button>
              )}
            </div>
            <DataTable
              rows={calendar}
              rowKey={(e) => e.id}
              columns={[
                {
                  key: 'layer',
                  header: 'Vrstva',
                  render: (e) => (
                    <Badge tone={e.status === 'alert' ? 'warning' : 'info'}>
                      {formatCalendarLayer(e.layer)}
                    </Badge>
                  ),
                },
                {
                  key: 'title',
                  header: 'Událost',
                  render: (e) => (
                    <div>
                      <div style={{ fontWeight: 600 }}>{applyCzechTypography(e.title)}</div>
                      {e.description && (
                        <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)', marginTop: 4 }}>
                          {applyCzechTypography(e.description)}
                        </div>
                      )}
                    </div>
                  ),
                },
                {
                  key: 'species',
                  header: 'Druh / Pacient',
                  render: (e) => {
                    const matched = resolveEventPatients(e);
                    if (matched.length === 0) {
                      return <span style={{ color: 'var(--vet-text-subtle)' }}>—</span>;
                    }
                    const uniqueSpecies = Array.from(new Set(matched.map((p) => p.speciesName)));
                    const uniqueCats = Array.from(
                      new Set(matched.map((p) => CATEGORY_SHORT_LABELS[p.category]))
                    );
                    const names = matched.map((p) => p.name);
                    return (
                      <div>
                        <div style={{ fontWeight: 600 }}>{uniqueSpecies.join(', ')}</div>
                        <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)', marginTop: 3 }}>
                          {uniqueCats.join(', ')} · {names.join(', ')}
                        </div>
                      </div>
                    );
                  },
                },
                {
                  key: 'time',
                  header: 'Čas',
                  numeric: true,
                  render: (e) => (e.allDay ? 'Celý den' : e.startAt.slice(11, 16)),
                },
                {
                  key: 'priority',
                  header: 'Priorita',
                  render: (e) => (
                    <Badge tone={e.priority === 'urgent' ? 'danger' : e.priority === 'today' ? 'warning' : 'neutral'}>
                      {formatPriority(e.priority)}
                    </Badge>
                  ),
                },
              ]}
            />
          </section>
        </div>
      )}

      {tab === 'm01' && modules.M01 && (
        <VisitsWorkspace
          api={api}
          patients={patients}
          clients={clients}
          practiceName={practice?.name}
          openNewTrigger={openNewVisitNonce}
          onCreatePatient={() => setPatientDrawerOpen(true)}
        />
      )}
      {tab === 'm02' && modules.M02 && (
        <CalendarRoutesWorkspace
          mode="calendar"
          api={api}
          clients={clients}
          patients={patients}
          calendar={calendar}
          onRefreshCore={loadData}
          onOpenPatient={(p) => {
            setSelectedPatient(p);
            setTab('patients');
          }}
          onOpenClient={(c) => {
            setSelectedClient(c);
            setTab('clients');
          }}
        />
      )}
      {tab === 'm02-routes' && modules.M02 && (
        <CalendarRoutesWorkspace
          mode="routes"
          api={api}
          clients={clients}
          patients={patients}
          calendar={calendar}
          onRefreshCore={loadData}
          onOpenPatient={(p) => {
            setSelectedPatient(p);
            setTab('patients');
          }}
          onOpenClient={(c) => {
            setSelectedClient(c);
            setTab('clients');
          }}
        />
      )}
      {tab === 'm03' && modules.M03 && (
        <InventoryWorkspace
          api={api}
          patients={patients}
          clients={clients}
          catalog={catalog}
          onRefreshCore={loadData}
        />
      )}
      {tab === 'm04' && modules.M04 && (
        <BillingWorkspace
          api={api}
          clients={clients}
          patients={patients}
          catalog={catalog}
          onCreateClient={() => setClientDrawerOpen(true)}
        />
      )}
      {tab === 'm11' && modules.M11 && <AiAssistantWorkspace api={api} patients={patients} />}
      {(['m05', 'm06', 'm07', 'm08', 'm09', 'm10', 'm12', 'm13'] as const).map((tid) => {
        const modKey = tid.toUpperCase() as 'M05' | 'M06' | 'M07' | 'M08' | 'M09' | 'M10' | 'M12' | 'M13';
        if (tab !== tid || !modules[modKey]) return null;
        return (
          <OptionalModuleWorkspace
            key={tid}
            moduleId={modKey}
            clients={clients}
            patients={patients}
            catalog={catalog}
            onNavigate={setTab}
          />
        );
      })}

      {tab === 'clients' && (
        selectedClient ? (
          <ClientProfilePage
            client={selectedClient}
            patients={patients}
            calendarEvents={calendar}
            m01Enabled={Boolean(modules.M01)}
            m02Enabled={Boolean(modules.M02)}
            m04Enabled={Boolean(modules.M04)}
            existingCities={Array.from(
              new Set(clients.map((c) => c.billingAddress.city).filter(Boolean))
            )}
            api={api}
            onBack={() => setSelectedClient(null)}
            onUpdated={(updated) => {
              setSelectedClient(updated);
              setClients((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
            }}
            onOpenPatient={(p) => {
              setSelectedClient(null);
              setSelectedPatient(p);
              setTab('patients');
            }}
            onCreatePatientForClient={(cid) => {
              setPrefillPatientClientId(cid);
              setPatientDrawerOpen(true);
            }}
            onStartVisit={() => {
              setSelectedClient(null);
              setTab('m01');
              setOpenNewVisitNonce((n) => n + 1);
            }}
          />
        ) : (
        <div>
          <PageHeader
            title="Klienti a farmy"
            count={clients.length}
            subtitle="Správa majitelů pacientů, stájí a hospodářství včetně přímého napojení na ARES 2."
            actions={
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <Button variant="secondary" onClick={() => setCsvImportOpen(true)}>
                  <FileSpreadsheet size={16} /> Import CSV
                </Button>
                <Button onClick={() => setClientDrawerOpen(true)}>
                  <Plus size={16} /> Nový klient
                </Button>
              </div>
            }
          />
          {csvNotice && (
            <div style={{ marginBottom: 14 }}>
              <Card tone="mint">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                  <span style={{ fontWeight: 600, color: 'var(--vet-brand-green)' }}>{csvNotice}</span>
                  <Button variant="tertiary" size="sm" onClick={() => setCsvNotice(null)}>
                    Skrýt
                  </Button>
                </div>
              </Card>
            </div>
          )}

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 12,
              flexWrap: 'wrap',
              marginBottom: 14,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <ViewModeSwitcher mode={clientsViewMode} onChange={setClientsViewMode} />
              <span className="vet-badge vet-badge-neutral tabular-nums">
                {formatPluralCz(filteredClients.length, 'klient', 'klienti', 'klientů')}
              </span>
              <Select
                aria-label="Filtrovat podle typu klienta"
                className="vet-filter-select"
                value={clientTypeFilter}
                onChange={(e) => setClientTypeFilter(e.target.value as any)}
              >
                <option value="ALL">Všechny typy subjektů</option>
                <option value="person">Fyzická osoba</option>
                <option value="company">Firma / Stáj</option>
                <option value="farm">Farma (ÚEHz)</option>
                <option value="municipality">Obec / Město</option>
                <option value="rescue_station">Záchranná stanice</option>
              </Select>
            </div>
          </div>

          {clientsViewMode === 'cards' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <div style={{ width: 250 }}>
                  <Input
                    value={clientSearch}
                    onChange={(e) => setClientSearch(e.target.value)}
                    placeholder="Hledat jméno, obec, IČO…"
                  />
                </div>
              </div>
              {filteredClients.length === 0 ? (
                <div
                  style={{
                    padding: '40px 20px',
                    textAlign: 'center',
                    borderRadius: 12,
                    border: '1px solid var(--vet-border)',
                    background: '#ffffff',
                    color: 'var(--vet-text-muted)',
                    fontSize: 15,
                  }}
                >
                  Zatím zde nejsou žádní klienti.
                </div>
              ) : (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))',
                    gap: 14,
                  }}
                >
                  {filteredClients.map((c) => {
                    const petCount = patients.filter((p) => p.clientId === c.id).length;
                    return (
                      <div
                        key={c.id}
                        onClick={() => setSelectedClient(c)}
                        style={{
                          padding: '16px',
                          borderRadius: 12,
                          border: '1px solid var(--vet-border)',
                          background: '#ffffff',
                          cursor: 'pointer',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 8,
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                          <strong style={{ fontSize: 16, color: 'var(--vet-text)' }}>{c.displayName}</strong>
                          <Badge tone="neutral">{formatClientType(c.type)}</Badge>
                        </div>
                        <div style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>
                          {c.phone || '—'} · {c.billingAddress.city || '—'}
                        </div>
                        <div
                          style={{
                            marginTop: 4,
                            paddingTop: 10,
                            borderTop: '1px solid var(--vet-border-subtle)',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 8,
                          }}
                        >
                          <span style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>
                            {formatPluralCz(petCount, 'pacient', 'pacienti', 'pacientů')}
                          </span>
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={(e) => {
                              e.stopPropagation();
                              setPrefillPatientClientId(c.id);
                              setPatientDrawerOpen(true);
                            }}
                          >
                            + Pacient
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <DataTable
              rows={filteredClients}
              rowKey={(c) => c.id}
              onRowClick={(c) => setSelectedClient(c)}
              selectable
              paginated
              customizableColumnsKey="clients-v1"
              searchValue={clientSearch}
              onSearchChange={setClientSearch}
              searchPlaceholder="Hledat jméno, obec, telefon, IČO…"
              bulkActions={[
                {
                  id: 'export',
                  label: 'Exportovat CSV',
                  onClick: (sel, clear) => {
                    downloadCsv(
                      'klienti-vet360.csv',
                      ['Název', 'Typ', 'Telefon', 'E-mail', 'Obec', 'IČO / ÚEHz'],
                      sel.map((c) => [
                        c.displayName,
                        formatClientType(c.type),
                        c.phone,
                        c.email ?? '',
                        c.billingAddress.city ?? '',
                        c.farmNumber || c.ico || '',
                      ])
                    );
                    clear();
                  },
                },
              ]}
              columns={[
                {
                  key: 'name',
                  header: 'Název / Jméno',
                  locked: true,
                  minWidth: 220,
                  sortValue: (c) => c.displayName,
                  render: (c) => (
                    <div>
                      <div style={{ fontWeight: 600 }}>{c.displayName}</div>
                      {c.arrivalNote && (
                        <div style={{ fontSize: 13, color: 'var(--vet-text-muted)', marginTop: 2 }}>
                          {applyCzechTypography(c.arrivalNote)}
                        </div>
                      )}
                    </div>
                  ),
                },
                {
                  key: 'type',
                  header: 'Typ',
                  sortValue: (c) => formatClientType(c.type),
                  render: (c) => (
                    <Badge tone={c.type === 'farm' ? 'info' : 'neutral'}>
                      {formatClientType(c.type)}
                    </Badge>
                  ),
                },
                {
                  key: 'animalsCount',
                  header: 'Pacienti',
                  numeric: true,
                  sortValue: (c) => patients.filter((p) => p.clientId === c.id).length,
                  render: (c) => (
                    <strong>{patients.filter((p) => p.clientId === c.id).length}</strong>
                  ),
                },
                {
                  key: 'ids',
                  header: 'IČO / Hospodářství',
                  numeric: true,
                  sortValue: (c) => c.farmNumber || c.ico || '',
                  render: (c) => c.farmNumber || c.ico || '—',
                },
                {
                  key: 'city',
                  header: 'Obec',
                  sortValue: (c) => c.billingAddress.city || '',
                  render: (c) => c.billingAddress.city || '—',
                },
                {
                  key: 'phone',
                  header: 'Telefon',
                  numeric: true,
                  sortValue: (c) => c.phone,
                  render: (c) => c.phone,
                },
                {
                  key: 'email',
                  header: 'E-mail',
                  defaultHidden: true,
                  sortValue: (c) => c.email ?? '',
                  render: (c) => c.email || '—',
                },
              ]}
            />
          )}
        </div>
        )
      )}

      {tab === 'patients' && (
        selectedPatient ? (
          <PatientProfilePage
            patient={selectedPatient}
            owner={clientMap.get(selectedPatient.clientId)}
            calendarEvents={calendar}
            m01Enabled={Boolean(modules.M01)}
            api={api}
            onBack={() => setSelectedPatient(null)}
            onUpdated={(updated) => {
              setSelectedPatient(updated);
              setPatients((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
            }}
            onOpenClient={(c) => {
              setSelectedPatient(null);
              setSelectedClient(c);
              setTab('clients');
            }}
            onStartVisit={() => {
              setSelectedPatient(null);
              setTab('m01');
              setOpenNewVisitNonce((n) => n + 1);
            }}
          />
        ) : (
        <div>
          <PageHeader
            title="Pacienti"
            count={patients.length}
            subtitle="Kliknutím na záznam otevřete kompletní profil pacienta s historií, poznámkami a QR kartou."
            actions={
              <Button
                onClick={() => {
                  setPrefillPatientClientId(undefined);
                  setPatientDrawerOpen(true);
                }}
              >
                <Plus size={16} /> Nový pacient
              </Button>
            }
          />

          <UnderlineTabs
            activeId={patientCategoryFilter}
            onChange={(id) => setPatientCategoryFilter(id as 'ALL' | PatientCategory)}
            tabs={[
              { id: 'ALL', label: 'Vše', count: patients.length },
              ...(
                ['COMPANION', 'EQUINE', 'LIVESTOCK', 'EXOTIC', 'WILDLIFE'] as PatientCategory[]
              ).map((cat) => ({
                id: cat,
                label: CATEGORY_SHORT_LABELS[cat],
                count: patients.filter((p) => p.category === cat).length,
              })),
            ]}
          />

          {patientsViewMode === 'cards' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <ViewModeSwitcher mode={patientsViewMode} onChange={setPatientsViewMode} />
                  <span className="vet-badge vet-badge-neutral tabular-nums">
                    {formatPluralCz(filteredPatients.length, 'pacient', 'pacienti', 'pacientů')}
                  </span>
                </div>
                <div style={{ width: 250 }}>
                  <Input
                    value={patientSearch}
                    onChange={(e) => setPatientSearch(e.target.value)}
                    placeholder="Hledat jméno, UID, druh nebo majitele…"
                  />
                </div>
              </div>
              {filteredPatients.length === 0 ? (
                <div
                  style={{
                    padding: '40px 20px',
                    textAlign: 'center',
                    borderRadius: 12,
                    border: '1px solid var(--vet-border)',
                    background: '#ffffff',
                    color: 'var(--vet-text-muted)',
                    fontSize: 15,
                  }}
                >
                  Zatím zde nejsou žádní pacienti.
                </div>
              ) : (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))',
                    gap: 14,
                  }}
                >
                  {filteredPatients.map((p) => {
                    const owner = clientMap.get(p.clientId);
                    return (
                      <div
                        key={p.id}
                        onClick={() => setSelectedPatient(p)}
                        style={{
                          padding: '16px',
                          borderRadius: 12,
                          border: '1px solid var(--vet-border)',
                          background: '#ffffff',
                          cursor: 'pointer',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 8,
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                          <strong style={{ fontSize: 16, color: 'var(--vet-text)' }}>{p.name}</strong>
                          <Badge tone="neutral">{CATEGORY_LABELS[p.category]}</Badge>
                        </div>
                        <div style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>
                          {p.speciesName}
                          {p.breed ? ` · ${p.breed}` : ''}
                        </div>
                        <div
                          style={{
                            marginTop: 4,
                            paddingTop: 10,
                            borderTop: '1px solid var(--vet-border-subtle)',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 8,
                            fontSize: 13.5,
                            color: 'var(--vet-text-muted)',
                          }}
                        >
                          <span className="tabular-nums">{p.uid}</span>
                          <span>{owner?.displayName ?? '—'}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <DataTable
              rows={filteredPatients}
              rowKey={(p) => p.id}
              onRowClick={(p) => setSelectedPatient(p)}
              selectable
              paginated
              customizableColumnsKey="patients-v1"
              searchValue={patientSearch}
              onSearchChange={setPatientSearch}
              searchPlaceholder="Hledat jméno, UID, druh nebo majitele…"
              toolbarLeft={
                <>
                  <ViewModeSwitcher mode={patientsViewMode} onChange={setPatientsViewMode} />
                  <span className="vet-badge vet-badge-neutral tabular-nums">
                    {formatPluralCz(filteredPatients.length, 'pacient', 'pacienti', 'pacientů')}
                  </span>
                </>
              }
              bulkActions={[
                {
                  id: 'export',
                  label: 'Exportovat CSV',
                  onClick: (sel, clear) => {
                    downloadCsv(
                      'pacienti-vet360.csv',
                      ['UID', 'Jméno', 'Druh', 'Plemeno', 'Kategorie', 'Majitel'],
                      sel.map((p) => [
                        p.uid,
                        p.name,
                        p.speciesName,
                        p.breed ?? '',
                        CATEGORY_LABELS[p.category],
                        clientMap.get(p.clientId)?.displayName ?? '',
                      ])
                    );
                    clear();
                  },
                },
              ]}
              columns={[
                {
                  key: 'name',
                  header: 'Pacient / Druh',
                  locked: true,
                  minWidth: 220,
                  sortValue: (p) => p.name,
                  render: (p) => (
                    <div>
                      <div style={{ fontWeight: 600 }}>{p.name}</div>
                      <div style={{ fontSize: 13, color: 'var(--vet-text-muted)', marginTop: 2 }}>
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
                  render: (p) => <span style={{ fontWeight: 600 }}>{p.uid}</span>,
                },
                {
                  key: 'category',
                  header: 'Kategorie',
                  sortValue: (p) => CATEGORY_LABELS[p.category],
                  render: (p) => <Badge tone="info">{CATEGORY_LABELS[p.category]}</Badge>,
                },
                {
                  key: 'food',
                  header: 'Režim léčiv',
                  sortValue: (p) => (p.isFoodProducing ? 1 : 0),
                  render: (p) =>
                    p.isFoodProducing ? (
                      <Badge tone="warning">Potravinové</Badge>
                    ) : (
                      <Badge tone="neutral">Nepotravinové</Badge>
                    ),
                },
                {
                  key: 'owner',
                  header: 'Majitel',
                  sortValue: (p) => clientMap.get(p.clientId)?.displayName ?? '',
                  render: (p) => clientMap.get(p.clientId)?.displayName ?? '—',
                },
                {
                  key: 'latin',
                  header: 'Latinský název',
                  defaultHidden: true,
                  sortValue: (p) => p.latinName ?? '',
                  render: (p) => p.latinName || '—',
                },
                {
                  key: 'breed',
                  header: 'Plemeno',
                  defaultHidden: true,
                  sortValue: (p) => p.breed ?? '',
                  render: (p) => p.breed || '—',
                },
              ]}
            />
          )}
        </div>
        )
      )}

      {tab === 'catalog' && (
        <CatalogWorkspace
          api={api}
          catalog={catalog}
          clients={clients}
          onRefreshCore={loadData}
        />
      )}

      {tab === 'lists' && <ListsWorkspace api={api} />}

      {tab === 'help' && <HelpCenterPage onNavigate={setTab} />}

      {tab === 'settings' && (
        <SettingsPage
          api={api}
          user={user}
          practice={practice}
          modules={modules}
          moduleDescriptions={MODULE_DESCRIPTIONS}
          onToggleModule={handleToggleModule}
          onDownloadBackup={handleDownloadBackup}
          onLogout={handleLogout}
          onProfileUpdated={(nextUser, nextPractice) => {
            setUser(nextUser);
            if (nextPractice) setPractice(nextPractice);
          }}
        />
      )}

      <ClientFormDrawer
        open={clientDrawerOpen}
        onClose={() => setClientDrawerOpen(false)}
        existingCities={Array.from(
          new Set(clients.map((c) => c.billingAddress.city).filter(Boolean))
        )}
        api={api}
        onSaved={async (savedClient) => {
          await loadData();
          if (patientDrawerOpen && savedClient?.id) {
            setPrefillPatientClientId(savedClient.id);
          }
        }}
      />
      <ClientCsvImportDrawer
        open={csvImportOpen}
        api={api}
        onClose={() => setCsvImportOpen(false)}
        onImported={async (msg) => {
          setCsvNotice(msg);
          await loadData();
        }}
      />
      <NewPatientDrawer
        open={patientDrawerOpen}
        onClose={() => {
          setPatientDrawerOpen(false);
          setPrefillPatientClientId(undefined);
        }}
        clients={clients}
        api={api}
        onCreated={loadData}
        onCreateClient={() => setClientDrawerOpen(true)}
        defaultCategory={patientCategoryFilter === 'ALL' ? 'COMPANION' : patientCategoryFilter}
        initialClientId={prefillPatientClientId}
      />
    </SidebarLayout>
    </DictationProvider>
  );
};

const PATIENT_SEGMENT_META: Array<{
  category: PatientCategory;
  title: string;
  hint: string;
  ownerLabel: string;
  nameLabel: string;
  namePlaceholder: string;
}> = [
  {
    category: 'COMPANION',
    title: 'Domácí zvířata',
    hint: 'Psi, kočky, hlodavci',
    ownerLabel: 'Majitel',
    nameLabel: 'Jméno pacienta',
    namePlaceholder: 'Např. Bety',
  },
  {
    category: 'EQUINE',
    title: 'Koně',
    hint: 'Koně, poníci, osli',
    ownerLabel: 'Majitel / stáj',
    nameLabel: 'Jméno koně',
    namePlaceholder: 'Např. Apollo',
  },
  {
    category: 'LIVESTOCK',
    title: 'Hospodářská',
    hint: 'Skot, ovce, drůbež, ryby',
    ownerLabel: 'Chovatel / farma',
    nameLabel: 'Jméno / označení kusu',
    namePlaceholder: 'Např. Dojnice 042',
  },
  {
    category: 'EXOTIC',
    title: 'Exotická',
    hint: 'Ptáci, plazi, terária',
    ownerLabel: 'Majitel / chovatel',
    nameLabel: 'Jméno pacienta',
    namePlaceholder: 'Např. Kiwi',
  },
  {
    category: 'WILDLIFE',
    title: 'Divoká',
    hint: 'Nález / záchranná stanice',
    ownerLabel: 'Nálezce / záchranná stanice',
    nameLabel: 'Označení nálezu',
    namePlaceholder: 'Např. Ježek – Sázava',
  },
];

const buildCustomSpeciesCode = (name: string): string => {
  const letters = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z]/g, '')
    .toUpperCase()
    .slice(0, 3);
  return letters.length >= 2 ? letters : 'JIN';
};

const NewPatientDrawer: React.FC<{
  open: boolean;
  onClose: () => void;
  clients: Client[];
  api: ReturnType<typeof createApiClient>;
  onCreated: () => Promise<void>;
  onCreateClient?: () => void;
  defaultCategory?: PatientCategory;
  initialClientId?: string;
}> = ({
  open,
  onClose,
  clients,
  api,
  onCreated,
  onCreateClient,
  defaultCategory = 'COMPANION',
  initialClientId,
}) => {
  const [category, setCategory] = useState<PatientCategory>(defaultCategory);
  const [clientId, setClientId] = useState(initialClientId ?? clients[0]?.id ?? '');
  const [name, setName] = useState('');
  const [speciesText, setSpeciesText] = useState(() => getSpeciesByCategory(defaultCategory)[0]?.czechName ?? 'Pes domácí');
  const [selectedSpeciesEntry, setSelectedSpeciesEntry] = useState<SpeciesTaxonomyEntry | undefined>(
    () => getSpeciesByCategory(defaultCategory)[0]
  );
  const [breed, setBreed] = useState('');
  const [externalIdValue, setExternalIdValue] = useState('');
  const [isFoodProducing, setIsFoodProducing] = useState(false);
  const [isGroup, setIsGroup] = useState(false);
  const [animalCount, setAnimalCount] = useState('10');
  const [husbandryNotes, setHusbandryNotes] = useState('');
  const [wildlifeOriginNote, setWildlifeOriginNote] = useState('');

  useEffect(() => {
    if (!clientId && clients[0]) setClientId(clients[0].id);
  }, [clientId, clients]);

  const applyCategorySelection = (nextCat: PatientCategory) => {
    setCategory(nextCat);
    const firstSpecies = getSpeciesByCategory(nextCat)[0];
    setSelectedSpeciesEntry(firstSpecies);
    setSpeciesText(firstSpecies?.czechName ?? '');
    setBreed('');
    setExternalIdValue('');
    setIsFoodProducing(firstSpecies?.defaultFoodProducing ?? false);
    setIsGroup(
      nextCat === 'LIVESTOCK' &&
        Boolean(firstSpecies && ['KUR', 'KRO', 'KAC', 'VCE', 'RYB'].includes(firstSpecies.code))
    );
    setHusbandryNotes('');
    setWildlifeOriginNote('');
  };

  useEffect(() => {
    if (open) {
      applyCategorySelection(defaultCategory);
    }
  }, [open, defaultCategory]);

  useEffect(() => {
    if (open && initialClientId) {
      setClientId(initialClientId);
    }
  }, [open, initialClientId]);

  const categorySpecies = useMemo(() => getSpeciesByCategory(category), [category]);

  const matchedTaxonomy = useMemo(() => {
    if (selectedSpeciesEntry && selectedSpeciesEntry.category === category) {
      return selectedSpeciesEntry;
    }
    const q = speciesText.trim().toLowerCase();
    return categorySpecies.find((s) => s.czechName.toLowerCase() === q);
  }, [category, categorySpecies, selectedSpeciesEntry, speciesText]);

  const speciesOptions = useMemo(
    () =>
      categorySpecies.map((s) => ({
        value: s.czechName,
        label: s.czechName,
        subtitle: `${s.latinName}${s.subGroup ? ` · ${s.subGroup}` : ''}`,
        badge: s.subGroup,
        meta: s,
      })),
    [categorySpecies]
  );

  const breedOptions = useMemo(
    () =>
      (matchedTaxonomy?.commonBreeds ?? []).map((b) => ({
        value: b,
        label: b,
      })),
    [matchedTaxonomy]
  );

  const loadSpeciesOptions = useCallback(
    async (q: string) => {
      const res = await api.get<{ items: SpeciesTaxonomyEntry[] }>(
        `/api/v1/taxonomy/species?category=${category}&q=${encodeURIComponent(q)}&limit=35`
      );
      return res.items.map((s) => ({
        value: s.czechName,
        label: s.czechName,
        subtitle: `${s.latinName}${s.subGroup ? ` · ${s.subGroup}` : ''}`,
        badge: s.subGroup,
        meta: s,
      }));
    },
    [api, category]
  );

  const matchedSpeciesCode = matchedTaxonomy?.code ?? '';

  const loadBreedOptions = useCallback(
    async (q: string) => {
      if (!matchedSpeciesCode) return [];
      const res = await api.get<{ items: string[] }>(
        `/api/v1/taxonomy/breeds?speciesCode=${encodeURIComponent(matchedSpeciesCode)}&q=${encodeURIComponent(q)}&limit=40`
      );
      return res.items.map((b) => ({
        value: b,
        label: b,
      }));
    },
    [api, matchedSpeciesCode]
  );

  const segmentMeta = useMemo(
    () =>
      PATIENT_SEGMENT_META.find((m) => m.category === category) ?? PATIENT_SEGMENT_META[0],
    [category]
  );

  const resolveExternalIdType = (): ExternalIdType => {
    if (category === 'EQUINE') return 'EQUINE_UELN';
    if (category === 'LIVESTOCK') return 'EAR_TAG';
    if (category === 'EXOTIC') return 'CITES';
    return 'CHIP';
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedSpecies = speciesText.trim() || matchedTaxonomy?.czechName || 'Jiný druh';
    const speciesCode = matchedTaxonomy?.code ?? buildCustomSpeciesCode(trimmedSpecies);
    const trimmedExternal = externalIdValue.trim();

    await api.post('/api/v1/patients', {
      clientId,
      name: name.trim(),
      category,
      isFoodProducing,
      equinePassportStatus:
        category === 'EQUINE'
          ? isFoodProducing
            ? 'FOOD_PRODUCING'
            : 'EXCLUDED_FROM_FOOD_CHAIN'
          : 'NOT_APPLICABLE',
      speciesCode,
      speciesName: matchedTaxonomy?.czechName ?? trimmedSpecies,
      latinName: matchedTaxonomy?.latinName,
      familyName: matchedTaxonomy?.familyName,
      itisTsn: matchedTaxonomy?.itisTsn,
      breed: breed.trim() || undefined,
      isGroup: category === 'LIVESTOCK' ? isGroup : false,
      animalCount:
        category === 'LIVESTOCK' && isGroup
          ? Math.max(1, Number.parseInt(animalCount, 10) || 1)
          : undefined,
      externalIds: trimmedExternal
        ? [{ type: resolveExternalIdType(), value: trimmedExternal }]
        : [],
      husbandryNotes: husbandryNotes.trim() || undefined,
      wildlifeOriginNote: category === 'WILDLIFE' ? wildlifeOriginNote.trim() || undefined : undefined,
    });
    setName('');
    setBreed('');
    setExternalIdValue('');
    setHusbandryNotes('');
    setWildlifeOriginNote('');
    onClose();
    await onCreated();
  };

  return (
    <SlideoutDrawer
      open={open}
      title="Nový pacient"
      subtitle="Výběr kategorie okamžitě přizpůsobí druhy, plemena i evidenci."
      width={520}
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="tertiary" onClick={onClose}>
            Zrušit
          </Button>
          <Button type="submit" form="new-patient-form">
            Uložit
          </Button>
        </>
      }
    >
      <form
        id="new-patient-form"
        onSubmit={submit}
        style={{ display: 'flex', flexDirection: 'column', gap: 18 }}
      >
        <Field label="Kategorie pacienta" required>
          <div className="vet-segment-grid" role="radiogroup" aria-label="Kategorie pacienta">
            {PATIENT_SEGMENT_META.map((seg) => {
              const active = seg.category === category;
              return (
                <button
                  key={seg.category}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={`vet-segment-pill ${active ? 'vet-segment-pill-active' : ''}`}
                  onClick={() => applyCategorySelection(seg.category)}
                >
                  <span style={{ fontWeight: 600 }}>{seg.title}</span>
                  <span
                    style={{
                      fontSize: 12,
                      color: active ? 'var(--vet-iris)' : 'var(--vet-text-muted)',
                      fontWeight: 400,
                    }}
                  >
                    {seg.hint}
                  </span>
                </button>
              );
            })}
          </div>
        </Field>

        <Field label={segmentMeta.ownerLabel} required>
          <Select
            searchable
            searchPlaceholder="Hledat majitele…"
            createActionLabel="Přidat klienta"
            onCreateAction={onCreateClient}
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
          >
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.displayName}
              </option>
            ))}
          </Select>
        </Field>

        <Field label={`Druh (${segmentMeta.title})`} required>
          <AutocompleteInput
            listKey={`core-species-${category}`}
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
              setBreed('');
              if (entry) {
                setIsFoodProducing(entry.defaultFoodProducing);
                if (category === 'LIVESTOCK') {
                  setIsGroup(['KUR', 'KRO', 'KAC', 'VCE', 'RYB'].includes(entry.code));
                }
              }
            }}
            onClear={() => {
              setSelectedSpeciesEntry(undefined);
              setSpeciesText('');
              setBreed('');
            }}
            options={speciesOptions}
            loadOptions={loadSpeciesOptions}
            minQueryLength={0}
            allowCreate
            createLabel="Přidat vlastní druh"
            placeholder="Vyberte nebo napište druh z tohoto segmentu…"
            required
          />
        </Field>

        <Field label={category === 'WILDLIFE' ? 'Varianta / druhové určení' : 'Plemeno'}>
          <AutocompleteInput
            listKey={`core-breeds-${category}-${matchedTaxonomy?.code ?? 'custom'}`}
            value={breed}
            onChange={setBreed}
            onClear={() => setBreed('')}
            options={breedOptions}
            loadOptions={matchedSpeciesCode ? loadBreedOptions : undefined}
            minQueryLength={0}
            allowCreate
            createLabel="Přidat plemeno"
            placeholder={
              matchedTaxonomy?.commonBreeds?.[0]
                ? `Např. ${matchedTaxonomy.commonBreeds[0]}`
                : 'Nepovinné'
            }
          />
        </Field>

        <Field
          label={
            category === 'LIVESTOCK' && isGroup
              ? 'Označení skupiny / stáda'
              : segmentMeta.nameLabel
          }
          required
        >
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={
              category === 'LIVESTOCK' && isGroup
                ? 'Např. Hejno nosnic – výběh sever'
                : segmentMeta.namePlaceholder
            }
            required
          />
        </Field>

        {category === 'COMPANION' && (
          <Field label="Číslo mikročipu">
            <Input
              value={externalIdValue}
              onChange={(e) => setExternalIdValue(e.target.value)}
              placeholder="Např. 203098100123456"
            />
          </Field>
        )}

        {category === 'EQUINE' && (
          <>
            <Field label="UELN / číslo čipu (ÚEK)">
              <Input
                value={externalIdValue}
                onChange={(e) => setExternalIdValue(e.target.value)}
                placeholder="Např. 203009000123456"
              />
            </Field>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: 13.5, fontWeight: 600 }}>Status v průkazu koně</div>
              <Switch
                checked={isFoodProducing}
                onChange={setIsFoodProducing}
                label={
                  isFoodProducing
                    ? 'Potravinový kůň (nutná evidence ochranných lhůt)'
                    : 'Vyřazen z potravního řetězce (nepotravinový kůň)'
                }
              />
            </div>
          </>
        )}

        {category === 'LIVESTOCK' && (
          <>
            <Field label="Ušní známka / kód ÚEHz">
              <Input
                value={externalIdValue}
                onChange={(e) => setExternalIdValue(e.target.value)}
                placeholder="Např. CZ 452190-042"
              />
            </Field>
            {isGroup && (
              <Field label="Počet kusů ve skupině">
                <Input
                  type="number"
                  min={1}
                  value={animalCount}
                  onChange={(e) => setAnimalCount(e.target.value)}
                />
              </Field>
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: 13.5, fontWeight: 600 }}>Režim evidence a léčiv</div>
              <Switch
                checked={isGroup}
                onChange={setIsGroup}
                label="Skupinová karta (stádo, hejno, včelstvo, sádky)"
              />
              <Switch
                checked={isFoodProducing}
                onChange={setIsFoodProducing}
                label={
                  isFoodProducing
                    ? 'Potravinový pacient (hlídat ochranné lhůty EU 2019/6)'
                    : 'Nepotravinový hospodářský chov (hobby / alpaka)'
                }
              />
            </div>
          </>
        )}

        {category === 'EXOTIC' && (
          <>
            <Field label="CITES / kroužek / čip">
              <Input
                value={externalIdValue}
                onChange={(e) => setExternalIdValue(e.target.value)}
                placeholder="Např. CZ-CITES-2026-014"
              />
            </Field>
            {matchedTaxonomy?.requiresFoodProducingChoice && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ fontSize: 13.5, fontWeight: 600 }}>Režim léčiv</div>
                <Switch
                  checked={isFoodProducing}
                  onChange={setIsFoodProducing}
                  label={
                    isFoodProducing
                      ? 'Potravinový pacient'
                      : 'Nepotravinový pacient (zájmový chov)'
                  }
                />
              </div>
            )}
          </>
        )}

        {category === 'WILDLIFE' && (
          <Field label="Místo a okolnosti nálezu">
            <Input
              value={wildlifeOriginNote}
              onChange={(e) => setWildlifeOriginNote(e.target.value)}
              placeholder="Např. U silnice za obcí Sázava, poraněné křídlo"
            />
          </Field>
        )}

        <Field label="Poznámka k pacientovi">
          <Textarea
            rows={3}
            value={husbandryNotes}
            onChange={(e) => setHusbandryNotes(e.target.value)}
            placeholder={
              category === 'EXOTIC'
                ? 'Teplota terária, UV, vlhkost, povaha, podmínky chovu…'
                : category === 'LIVESTOCK'
                  ? 'Ustájení, krmná dávka, alergie nebo provozní poznámka…'
                  : 'Povaha, alergie, bojácnost, reakce na zákroky, podmínky chovu…'
            }
          />
        </Field>
      </form>
    </SlideoutDrawer>
  );
};
