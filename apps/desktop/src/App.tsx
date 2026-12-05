import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Calendar,
  Download,
  Home,
  Package,
  PawPrint,
  Plus,
  Receipt,
  Settings,
  ShieldAlert,
  Sparkles,
  Stethoscope,
  Trash2,
  Users,
} from 'lucide-react';
import {
  applyCzechTypography,
  CATEGORY_LABELS,
  CATEGORY_SHORT_LABELS,
  formatCzk,
  getSpeciesByCategory,
  type CalendarEvent,
  type CatalogItem,
  type Client,
  type ClientType,
  type ClinicalAlert,
  type ExternalIdType,
  type ModuleId,
  type Patient,
  type PatientCategory,
  type PatientCustomTab,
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
import { OutboxQueue, useOnlineStatus } from '@vet360/offline-sync';
import {
  AutocompleteInput,
  Badge,
  Button,
  Card,
  createApiClient,
  DataTable,
  DictationProvider,
  Field,
  formatCalendarLayer,
  formatCalendarStatus,
  formatCatalogItemType,
  formatClientType,
  formatDateCz,
  formatExternalIdType,
  formatPluralCz,
  formatPriority,
  formatVisitStatus,
  Input,
  LoginCard,
  PageHeader,
  PatientQrCard,
  RichTextSlashEditor,
  Select,
  SidebarLayout,
  SlideoutDrawer,
  StatCard,
  Switch,
  TableToolbar,
  Textarea,
  UnderlineTabs,
  type NavItem,
  type VetTheme,
} from '@vet360/ui';

const MODULE_DESCRIPTIONS: Record<ModuleId, { name: string; desc: string }> = {
  M01: { name: 'Klinická dokumentace a návštěvy', desc: 'SOAP záznam, případy, dávkování a hlídání kontrol' },
  M02: { name: 'Kalendáře, rezervace a trasy (OSRM)', desc: '8 vrstev kalendářů, blokace, schvalování a trasy' },
  M03: { name: 'Sklad léčiv, šarže a Auto', desc: 'Hlavní sklad + auto, expirace, ochranné lhůty, léková kniha' },
  M04: { name: 'Účtenky, faktury, EET 2.0 a banka', desc: 'Doklady, SPAYD QR, EET 2.0, párování plateb' },
  M05: { name: 'Zásilkový výdej léčiv', desc: 'Expedice balíků, ÚSKVBL filtr výdeje, dopravci' },
  M06: { name: 'SMS / E-mail a připomínky', desc: 'Automatické připomínky očkování a lhůt' },
  M07: { name: 'Klientský portál pro majitele', desc: 'Samostatný web pro majitele zvířat' },
  M08: { name: 'Laboratorní integrace', desc: 'Žádanky a výsledky z laboratoří' },
  M09: { name: 'Registry ČR (CEP, ÚEHz, CITES)', desc: 'Konektory a exporty pro státní registry' },
  M10: { name: 'Hospitalizace (budoucí ordinace)', desc: 'Boxy/klece a hodinový medikační plán' },
  M11: { name: 'AI asistent (vypínatelný)', desc: 'Diktování, AI příjem z fotky krabičky/dodáku, doporučení' },
  M12: { name: 'Ekonomika a přehledy praxe', desc: 'Rentabilita výjezdů a spotřeba léčiv' },
  M13: { name: 'Tým, zaměstnanci a směny', desc: 'Více lékařů, vlastní auta, zastupování' },
};

const TOKEN_KEY = 'vet360_desktop_token';
const THEME_KEY = 'vet360_theme';

export const App: React.FC = () => {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(TOKEN_KEY));
  const [theme, setTheme] = useState<VetTheme>(
    () => (localStorage.getItem(THEME_KEY) as VetTheme | null) ?? 'brevo'
  );
  const [user, setUser] = useState<User | null>(null);
  const [practice, setPractice] = useState<Practice | null>(null);
  const [modules, setModules] = useState<PracticeModuleFlags>(DEFAULT_MODULE_FLAGS);

  const [tab, setTab] = useState<string>('dashboard');
  const [openNewVisitNonce, setOpenNewVisitNonce] = useState(0);
  const [clients, setClients] = useState<Client[]>([]);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [calendar, setCalendar] = useState<CalendarEvent[]>([]);
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null);

  const [clientSearch, setClientSearch] = useState('');
  const [clientTypeFilter, setClientTypeFilter] = useState<'ALL' | ClientType>('ALL');
  const [patientSearch, setPatientSearch] = useState('');
  const [patientCategoryFilter, setPatientCategoryFilter] = useState<'ALL' | PatientCategory>('ALL');
  const [catalogTab, setCatalogTab] = useState<'practice' | 'uskvbl'>('practice');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [settingsSection, setSettingsSection] = useState<'modules' | 'backup' | 'security'>('modules');

  const [uskvblQuery, setUskvblQuery] = useState('');
  const [uskvblResults, setUskvblResults] = useState<any[]>([]);
  const [clientDrawerOpen, setClientDrawerOpen] = useState(false);
  const [patientDrawerOpen, setPatientDrawerOpen] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);

  const online = useOnlineStatus();
  const outbox = useMemo(() => new OutboxQueue(undefined, 'desktop'), []);

  const api = useMemo(
    () =>
      createApiClient({
        baseUrl: (import.meta as any).env?.VITE_API_URL ?? 'http://localhost:3001',
        getToken: () => token,
      }),
    [token]
  );

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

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
  };

  const handleSearchUskvbl = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await api.get<{ preparations: any[] }>(
      `/api/v1/uskvbl/search?q=${encodeURIComponent(uskvblQuery)}`
    );
    setUskvblResults(res.preparations);
  };

  const handleToggleModule = async (id: ModuleId) => {
    const next = !modules[id];
    const res = await api.patch<{ modules: PracticeModuleFlags }>('/api/v1/modules', {
      [id]: next,
    });
    setModules(res.modules);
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
        title="Vet360 · Řídicí centrum"
        subtitle="Přihlášení do desktopové kanceláře veterinární praxe"
        onLogin={handleLogin}
      />
    );
  }

  const navItems: NavItem[] = [
    { id: 'dashboard', label: 'Přehled dne', icon: <Home size={19} strokeWidth={1.6} /> },
    { id: 'clients', label: 'Klienti', badge: clients.length, icon: <Users size={19} strokeWidth={1.6} /> },
    { id: 'patients', label: 'Zvířata', badge: patients.length, icon: <PawPrint size={19} strokeWidth={1.6} /> },
    ...(modules.M01
      ? [{ id: 'm01', label: 'Návštěvy', icon: <Stethoscope size={19} strokeWidth={1.6} /> }]
      : []),
    ...(modules.M02
      ? [{ id: 'm02', label: 'Kalendář & Trasy', icon: <Calendar size={19} strokeWidth={1.6} /> }]
      : []),
    ...(modules.M03
      ? [{ id: 'm03', label: 'Sklad léčiv', icon: <Package size={19} strokeWidth={1.6} /> }]
      : []),
    ...(modules.M04
      ? [{ id: 'm04', label: 'Doklady & EET', icon: <Receipt size={19} strokeWidth={1.6} /> }]
      : []),
    ...(modules.M11
      ? [{ id: 'm11', label: 'AI asistent', icon: <Sparkles size={19} strokeWidth={1.6} /> }]
      : []),
    { id: 'catalog', label: 'Ceník & ÚSKVBL', icon: <BookOpen size={19} strokeWidth={1.6} /> },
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

  const filteredCatalog = catalog.filter((i) => {
    if (!catalogSearch.trim()) return true;
    const q = catalogSearch.toLowerCase();
    return i.name.toLowerCase().includes(q) || i.code.toLowerCase().includes(q);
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
      appTitle="Vet360"
      practiceName={practice?.name ?? 'Veterinární praxe'}
      userName={user.fullName}
      navItems={navItems}
      activeId={tab}
      onNavigate={setTab}
      theme={theme}
      onThemeChange={setTheme}
      online={online}
      pendingCount={pendingCount}
      onSync={handleSync}
      onLogout={handleLogout}
    >
      {tab === 'dashboard' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
          <PageHeader
            title={`Dobrý den, ${user.fullName}`}
            subtitle={applyCzechTypography(
              `Aktivní přehled praxe ${practice?.name ?? ''}. Dnešní kalendář, hlídání lhůt a rychlé akce.`
            )}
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
              label="Katalog zvířat"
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
                  Celý kalendář & trasa <ArrowRight size={14} />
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
                        <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)', marginTop: 2 }}>
                          {applyCzechTypography(e.description)}
                        </div>
                      )}
                    </div>
                  ),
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
          openNewTrigger={openNewVisitNonce}
          onCreatePatient={() => setPatientDrawerOpen(true)}
        />
      )}
      {tab === 'm02' && modules.M02 && (
        <CalendarRoutesWorkspace
          api={api}
          clients={clients}
          calendar={calendar}
          onRefreshCore={loadData}
        />
      )}
      {tab === 'm03' && modules.M03 && <InventoryWorkspace api={api} patients={patients} />}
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

      {tab === 'clients' && (
        <div>
          <PageHeader
            title="Klienti a farmy"
            count={clients.length}
            subtitle="Správa majitelů zvířat, stájí a hospodářství včetně přímého napojení na ARES 2."
            actions={
              <Button onClick={() => setClientDrawerOpen(true)}>
                <Plus size={16} /> Nový klient
              </Button>
            }
          />
          <TableToolbar
            countText={`Zobrazeno: ${formatPluralCz(filteredClients.length, 'klient', 'klienti', 'klientů')} z ${clients.length}`}
            searchValue={clientSearch}
            onSearchChange={setClientSearch}
            searchPlaceholder="Hledat jméno, obec, telefon, IČO…"
            right={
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
            }
          />
          <DataTable
            rows={filteredClients}
            rowKey={(c) => c.id}
            columns={[
              {
                key: 'name',
                header: 'Název / Jméno',
                render: (c) => (
                  <div>
                    <div style={{ fontWeight: 600 }}>{c.displayName}</div>
                    {c.arrivalNote && (
                      <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)', marginTop: 2 }}>
                        {applyCzechTypography(c.arrivalNote)}
                      </div>
                    )}
                  </div>
                ),
              },
              {
                key: 'type',
                header: 'Typ',
                render: (c) => (
                  <Badge tone={c.type === 'farm' ? 'info' : 'neutral'}>
                    {formatClientType(c.type)}
                  </Badge>
                ),
              },
              {
                key: 'ids',
                header: 'IČO / Hospodářství',
                numeric: true,
                render: (c) => c.farmNumber || c.ico || '—',
              },
              { key: 'city', header: 'Obec', render: (c) => c.billingAddress.city || '—' },
              { key: 'phone', header: 'Telefon', numeric: true, render: (c) => c.phone },
            ]}
          />
        </div>
      )}

      {tab === 'patients' && (
        <div>
          <PageHeader
            title="Katalog zvířat"
            count={patients.length}
            subtitle="Kliknutím na řádek zobrazíte kartu zvířete s QR kódem, taxonomií ITIS a upozorněními."
            actions={
              <Button onClick={() => setPatientDrawerOpen(true)}>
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

          <TableToolbar
            countText={`Zobrazeno: ${formatPluralCz(filteredPatients.length, 'pacient', 'pacienti', 'pacientů')}`}
            searchValue={patientSearch}
            onSearchChange={setPatientSearch}
            searchPlaceholder="Hledat jméno, UID, druh nebo majitele…"
          />

          <DataTable
            rows={filteredPatients}
            rowKey={(p) => p.id}
            onRowClick={(p) => setSelectedPatient(p)}
            columns={[
              {
                key: 'uid',
                header: 'Interní UID',
                numeric: true,
                render: (p) => <span style={{ fontWeight: 600 }}>{p.uid}</span>,
              },
              {
                key: 'name',
                header: 'Pacient / Druh',
                render: (p) => (
                  <div>
                    <div style={{ fontWeight: 600 }}>{p.name}</div>
                    <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)', marginTop: 2 }}>
                      {p.speciesName}
                      {p.breed ? ` · ${p.breed}` : ''}
                      {p.latinName ? ` (${p.latinName})` : ''}
                    </div>
                  </div>
                ),
              },
              {
                key: 'category',
                header: 'Kategorie',
                render: (p) => <Badge tone="info">{CATEGORY_LABELS[p.category]}</Badge>,
              },
              {
                key: 'food',
                header: 'Režim léčiv',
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
                render: (p) => clientMap.get(p.clientId)?.displayName ?? '—',
              },
            ]}
          />
        </div>
      )}

      {tab === 'catalog' && (
        <div>
          <PageHeader
            title="Ceník & Registr léčiv ÚSKVBL"
            subtitle="Oddělený ceník výkonů, výjezdného a léčiv + lokální vyhledávání v českém registru ÚSKVBL."
          />

          <UnderlineTabs
            activeId={catalogTab}
            onChange={(id) => setCatalogTab(id as 'practice' | 'uskvbl')}
            tabs={[
              { id: 'practice', label: 'Ceník praxe', count: catalog.length },
              { id: 'uskvbl', label: 'Registr léčiv ÚSKVBL (2 269 přípravků)' },
            ]}
          />

          {catalogTab === 'practice' && (
            <>
              <TableToolbar
                countText={`Položky ceníku: ${filteredCatalog.length}`}
                searchValue={catalogSearch}
                onSearchChange={setCatalogSearch}
                searchPlaceholder="Hledat kód nebo název položky…"
              />
              <DataTable
                rows={filteredCatalog}
                rowKey={(i) => i.id}
                columns={[
                  { key: 'code', header: 'Kód', numeric: true, render: (i) => i.code },
                  {
                    key: 'name',
                    header: 'Položka',
                    render: (i) => <span style={{ fontWeight: 600 }}>{i.name}</span>,
                  },
                  {
                    key: 'type',
                    header: 'Skupina',
                    render: (i) => <Badge>{formatCatalogItemType(i.itemType)}</Badge>,
                  },
                  {
                    key: 'price',
                    header: 'Cena bez DPH',
                    numeric: true,
                    render: (i) => formatCzk(i.unitPriceNet),
                  },
                  { key: 'vat', header: 'DPH', numeric: true, render: (i) => `${i.vatRate} %` },
                ]}
              />
            </>
          )}

          {catalogTab === 'uskvbl' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
              <Card
                title="Vyhledávání v českém registru ÚSKVBL"
                subtitle="Hledejte podle názvu přípravku, účinné látky nebo registračního čísla."
              >
                <form onSubmit={handleSearchUskvbl} style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                  <div style={{ flex: 1, minWidth: 280 }}>
                    <Input
                      placeholder="Např. Melox, Buscopan, Amox…"
                      value={uskvblQuery}
                      onChange={(e) => setUskvblQuery(e.target.value)}
                    />
                  </div>
                  <Button type="submit">Hledat v ÚSKVBL</Button>
                </form>
              </Card>

              <DataTable
                rows={uskvblResults}
                rowKey={(r) => r.preparationId}
                emptyText="Zadejte název léku výše a klikněte na Hledat v ÚSKVBL."
                columns={[
                  {
                    key: 'name',
                    header: 'Přípravek ÚSKVBL',
                    render: (r) => (
                      <div>
                        <div style={{ fontWeight: 600 }}>{r.name}</div>
                        <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)', marginTop: 2 }}>
                          {r.substances.join(', ')} · Reg: {r.registrationNumber ?? '—'}
                        </div>
                      </div>
                    ),
                  },
                  {
                    key: 'species',
                    header: 'Cílové druhy',
                    render: (r) => r.targetSpecies.slice(0, 4).join(', ') || '—',
                  },
                  {
                    key: 'status',
                    header: 'Stav registrace',
                    render: (r) =>
                      r.cancelledInfo ? (
                        <Badge tone="danger">{r.cancelledInfo}</Badge>
                      ) : (
                        <Badge tone="success">Aktivní v ÚSKVBL</Badge>
                      ),
                  },
                ]}
              />
            </div>
          )}
        </div>
      )}

      {tab === 'settings' && (
        <div>
          <PageHeader
            title="Nastavení praxe"
            subtitle="Správa nezávislých modulů, zálohování Vet360 LITE a zabezpečení přihlášených zařízení."
          />

          <div className="vet-settings-shell">
            <aside className="vet-settings-nav">
              <button
                type="button"
                className={`vet-settings-nav-item ${
                  settingsSection === 'modules' ? 'vet-settings-nav-item-active' : ''
                }`}
                onClick={() => setSettingsSection('modules')}
              >
                <Settings size={17} /> Moduly praxe
              </button>
              <button
                type="button"
                className={`vet-settings-nav-item ${
                  settingsSection === 'backup' ? 'vet-settings-nav-item-active' : ''
                }`}
                onClick={() => setSettingsSection('backup')}
              >
                <Download size={17} /> Záloha & Vet360 LITE
              </button>
              <button
                type="button"
                className={`vet-settings-nav-item ${
                  settingsSection === 'security' ? 'vet-settings-nav-item-active' : ''
                }`}
                onClick={() => setSettingsSection('security')}
              >
                <ShieldAlert size={17} /> Zabezpečení relací
              </button>
            </aside>

            <div>
              {settingsSection === 'modules' && (
                <div>
                  <h2 style={{ margin: '0 0 8px 0', fontSize: '1.25rem', fontWeight: 600 }}>
                    Stavebnice nezávislých modulů
                  </h2>
                  <p style={{ margin: '0 0 20px 0', color: 'var(--vet-text-muted)', fontSize: 14.5 }}>
                    Zapínejte pouze funkce, které vaše praxe skutečně používá. Ostatní zůstanou skryté.
                  </p>
                  <DataTable
                    rows={Object.keys(MODULE_DESCRIPTIONS) as ModuleId[]}
                    rowKey={(id) => id}
                    columns={[
                      {
                        key: 'id',
                        header: 'Kód',
                        numeric: true,
                        render: (id) => <strong>{id}</strong>,
                      },
                      {
                        key: 'name',
                        header: 'Modul a účel',
                        render: (id) => (
                          <div>
                            <div style={{ fontWeight: 600 }}>{MODULE_DESCRIPTIONS[id].name}</div>
                            <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)', marginTop: 2 }}>
                              {MODULE_DESCRIPTIONS[id].desc}
                            </div>
                          </div>
                        ),
                      },
                      {
                        key: 'state',
                        header: 'Stav',
                        render: (id) =>
                          modules[id] ? (
                            <Badge tone="success">Zapnuto</Badge>
                          ) : (
                            <Badge tone="neutral">Vypnuto</Badge>
                          ),
                      },
                      {
                        key: 'action',
                        header: 'Akce',
                        render: (id) => (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => handleToggleModule(id)}
                          >
                            {modules[id] ? 'Vypnout' : 'Zapnout'}
                          </Button>
                        ),
                      },
                    ]}
                  />
                </div>
              )}

              {settingsSection === 'backup' && (
                <Card
                  tone="cream"
                  title="Záloha praxe a krizová nezávislost (Vet360 LITE)"
                  subtitle="Export kompletních dat v otevřených formátech bez závislosti na serveru."
                >
                  <p style={{ marginTop: 0, color: 'var(--vet-text-muted)', fontSize: 15 }}>
                    {applyCzechTypography(
                      'Stáhněte si kdykoliv kompletní data praxe v otevřeném formátu JSON nebo samostatný nouzový prohlížeč prohlizec.html, který funguje v notebooku i v terénu bez internetu.'
                    )}
                  </p>
                  <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 18 }}>
                    <Button onClick={() => handleDownloadBackup('html')}>
                      <Download size={16} /> Stáhnout prohlizec.html
                    </Button>
                    <Button variant="secondary" onClick={() => handleDownloadBackup('json')}>
                      Stáhnout úplný export JSON
                    </Button>
                  </div>
                </Card>
              )}

              {settingsSection === 'security' && (
                <Card
                  title="Vzdálené zneplatnění přístupu"
                  subtitle="Krizové odhlášení ztraceného telefonu nebo tabletu v terénu."
                >
                  <p style={{ marginTop: 0, color: 'var(--vet-text-muted)', fontSize: 15 }}>
                    {applyCzechTypography(
                      'Pokud ztratíte terénní telefon nebo tablet, jedním kliknutím okamžitě ukončíte všechny aktivní relace na všech zařízeních.'
                    )}
                  </p>
                  <Button
                    variant="danger"
                    onClick={async () => {
                      await api.post('/api/v1/auth/revoke-all', {});
                      await handleLogout();
                    }}
                  >
                    Vzdáleně odhlásit všechna zařízení
                  </Button>
                </Card>
              )}
            </div>
          </div>
        </div>
      )}

      <PatientDetailDrawer
        patient={selectedPatient}
        ownerName={selectedPatient ? clientMap.get(selectedPatient.clientId)?.displayName : undefined}
        calendarEvents={calendar}
        m01Enabled={Boolean(modules.M01)}
        api={api}
        onClose={() => setSelectedPatient(null)}
        onUpdated={(updated) => {
          setSelectedPatient(updated);
          setPatients((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
        }}
        onOpenVisits={() => {
          setSelectedPatient(null);
          setTab('visits');
        }}
      />

      <NewClientDrawer
        open={clientDrawerOpen}
        onClose={() => setClientDrawerOpen(false)}
        existingCities={Array.from(
          new Set(clients.map((c) => c.billingAddress.city).filter(Boolean))
        )}
        api={api}
        onCreated={loadData}
      />
      <NewPatientDrawer
        open={patientDrawerOpen}
        onClose={() => setPatientDrawerOpen(false)}
        clients={clients}
        api={api}
        onCreated={loadData}
        onCreateClient={() => setClientDrawerOpen(true)}
        defaultCategory={patientCategoryFilter === 'ALL' ? 'COMPANION' : patientCategoryFilter}
      />
    </SidebarLayout>
    </DictationProvider>
  );
};

const NewClientDrawer: React.FC<{
  open: boolean;
  onClose: () => void;
  existingCities: string[];
  api: ReturnType<typeof createApiClient>;
  onCreated: () => Promise<void>;
}> = ({ open, onClose, existingCities, api, onCreated }) => {
  const [displayName, setDisplayName] = useState('');
  const [ico, setIco] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('');
  const [type, setType] = useState<ClientType>('person');

  const cityOptions = useMemo(() => {
    const merged = Array.from(
      new Set([...existingCities, 'Benešov', 'Vlašim', 'Říčany', 'Praha', 'Sedlčany', 'Tábor'])
    );
    return merged.map((c) => ({ value: c }));
  }, [existingCities]);

  const lookupAres = async () => {
    if (ico.replace(/\D/g, '').length !== 8) return;
    const res = await api.get<any>(`/api/v1/ares/${ico.replace(/\D/g, '')}`);
    if (res.displayName) setDisplayName(res.displayName);
    if (res.address?.city) setCity(res.address.city);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.post('/api/v1/clients', {
      type,
      displayName,
      ico: ico || undefined,
      phone,
      billingAddress: { street: '', city, zip: '', country: 'CZ' },
    });
    setDisplayName('');
    setIco('');
    setPhone('');
    setCity('');
    onClose();
    await onCreated();
  };

  return (
    <SlideoutDrawer
      open={open}
      title="Nový klient"
      width={480}
      onClose={onClose}
      footer={
        <>
          <Button type="button" variant="tertiary" onClick={onClose}>
            Zrušit
          </Button>
          <Button type="submit" form="new-client-form">
            Uložit
          </Button>
        </>
      }
    >
      <form
        id="new-client-form"
        onSubmit={submit}
        style={{ display: 'flex', flexDirection: 'column', gap: 20 }}
      >
        <Field label="Typ">
          <Select
            allowCreate
            listKey="core-client-types"
            value={type}
            onChange={(e) => setType(e.target.value as ClientType)}
          >
            <option value="person">Fyzická osoba</option>
            <option value="company">Firma / Stáj</option>
            <option value="farm">Farma (ÚEHz)</option>
            <option value="municipality">Obec / Město</option>
            <option value="rescue_station">Záchranná stanice</option>
          </Select>
        </Field>
        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end' }}>
          <div style={{ flex: 1 }}>
            <Field label="IČO">
              <Input value={ico} onChange={(e) => setIco(e.target.value)} placeholder="12345678" />
            </Field>
          </div>
          <Button type="button" variant="secondary" onClick={lookupAres}>
            ARES
          </Button>
        </div>
        <Field label="Název" required>
          <Input
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Jan Novák / Stáj Podlesí"
            required
          />
        </Field>
        <Field label="Telefon" required>
          <Input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="+420 777 123 456"
            required
          />
        </Field>
        <Field label="Obec">
          <AutocompleteInput
            listKey="core-cities"
            value={city}
            onChange={setCity}
            options={cityOptions}
            placeholder="Benešov"
          />
        </Field>
      </form>
    </SlideoutDrawer>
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
    nameLabel: 'Jméno zvířete',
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
    nameLabel: 'Jméno zvířete',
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
}> = ({
  open,
  onClose,
  clients,
  api,
  onCreated,
  onCreateClient,
  defaultCategory = 'COMPANION',
}) => {
  const [category, setCategory] = useState<PatientCategory>(defaultCategory);
  const [clientId, setClientId] = useState(clients[0]?.id ?? '');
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
        <Field label="Kategorie zvířete" required>
          <div className="vet-segment-grid" role="radiogroup" aria-label="Kategorie zvířete">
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
                    ? 'Potravinové zvíře (hlídat ochranné lhůty EU 2019/6)'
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
                      ? 'Potravinové zvíře'
                      : 'Nepotravinové zvíře (zájmový chov)'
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

        <Field label="Poznámka ke zvířeti">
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

interface PatientVisitHistoryItem {
  id: string;
  visitNumber: string;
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

const PatientDetailDrawer: React.FC<{
  patient: Patient | null;
  ownerName?: string;
  calendarEvents: CalendarEvent[];
  m01Enabled: boolean;
  api: ReturnType<typeof createApiClient>;
  onClose: () => void;
  onUpdated: (patient: Patient) => void;
  onOpenVisits: () => void;
}> = ({
  patient,
  ownerName,
  calendarEvents,
  m01Enabled,
  api,
  onClose,
  onUpdated,
  onOpenVisits,
}) => {
  const [detailTab, setDetailTab] = useState<string>('overview');
  const [notesDraft, setNotesDraft] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [noteStatus, setNoteStatus] = useState<string | null>(null);

  const [customTabsDraft, setCustomTabsDraft] = useState<PatientCustomTab[]>([]);
  const [creatingTab, setCreatingTab] = useState(false);
  const [newTabTitle, setNewTabTitle] = useState('');
  const [savingCustomTab, setSavingCustomTab] = useState(false);
  const [customTabStatus, setCustomTabStatus] = useState<string | null>(null);

  const [addingAlert, setAddingAlert] = useState(false);
  const [alertLabel, setAlertLabel] = useState('Povaha / upozornění');
  const [alertDetail, setAlertDetail] = useState('');
  const [alertSeverity, setAlertSeverity] = useState<'high' | 'medium'>('medium');
  const [savingAlert, setSavingAlert] = useState(false);

  const [visits, setVisits] = useState<PatientVisitHistoryItem[]>([]);
  const [loadingVisits, setLoadingVisits] = useState(false);

  const patientEvents = useMemo(
    () =>
      patient
        ? calendarEvents
            .filter((e) => e.patientId === patient.id)
            .sort((a, b) => b.startAt.localeCompare(a.startAt))
        : [],
    [calendarEvents, patient]
  );

  useEffect(() => {
    if (!patient) return;
    setDetailTab('overview');
    setNotesDraft(patient.husbandryNotes ?? '');
    setNoteStatus(null);
    setCustomTabsDraft(patient.customTabs ?? []);
    setCreatingTab(false);
    setNewTabTitle('');
    setCustomTabStatus(null);
    setAddingAlert(false);
    setAlertDetail('');

    if (!m01Enabled) {
      setVisits([]);
      return;
    }

    let cancelled = false;
    setLoadingVisits(true);
    api
      .get<{ visits: PatientVisitHistoryItem[] }>(
        `/api/v1/m01/visits?patientId=${encodeURIComponent(patient.id)}`
      )
      .then((res) => {
        if (!cancelled) setVisits(res.visits ?? []);
      })
      .catch(() => {
        if (!cancelled) setVisits([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingVisits(false);
      });
    return () => {
      cancelled = true;
    };
  }, [api, m01Enabled, patient?.id]);

  const notesDirty = patient
    ? notesDraft.trim() !== (patient.husbandryNotes ?? '').trim()
    : false;

  const customTabsDirty = useMemo(() => {
    if (!patient) return false;
    return JSON.stringify(customTabsDraft) !== JSON.stringify(patient.customTabs ?? []);
  }, [customTabsDraft, patient]);

  const activeCustomTab = useMemo(
    () => customTabsDraft.find((t) => t.id === detailTab),
    [customTabsDraft, detailTab]
  );

  const saveNotes = async () => {
    if (!patient) return;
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
    if (!patient || !newTabTitle.trim()) return;
    const now = new Date().toISOString();
    const newTab: PatientCustomTab = {
      id: `tab-${Date.now()}`,
      title: newTabTitle.trim(),
      createdAt: now,
      sections: [
        {
          id: `sec-${Date.now()}`,
          title: 'Základní záznam',
          contentHtml: '',
          updatedAt: now,
        },
      ],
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
      setDetailTab(newTab.id);
      setCustomTabStatus(null);
    } finally {
      setSavingCustomTab(false);
    }
  };

  const saveCustomTabs = async (overrideTabs?: PatientCustomTab[], feedback = 'Záložka uložena.') => {
    if (!patient) return;
    const payload = overrideTabs ?? customTabsDraft;
    setSavingCustomTab(true);
    setCustomTabStatus(null);
    try {
      const res = await api.patch<{ patient: Patient }>(`/api/v1/patients/${patient.id}`, {
        customTabs: payload,
      });
      onUpdated(res.patient);
      setCustomTabsDraft(res.patient.customTabs ?? payload);
      setCustomTabStatus(feedback);
    } finally {
      setSavingCustomTab(false);
    }
  };

  const addSectionToActiveTab = () => {
    if (!activeCustomTab) return;
    const now = new Date().toISOString();
    setCustomTabsDraft((prev) =>
      prev.map((t) =>
        t.id === activeCustomTab.id
          ? {
              ...t,
              sections: [
                ...t.sections,
                {
                  id: `sec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  title: `Nové pole ${t.sections.length + 1}`,
                  contentHtml: '',
                  updatedAt: now,
                },
              ],
            }
          : t
      )
    );
    setCustomTabStatus(null);
  };

  const updateActiveTabTitle = (title: string) => {
    if (!activeCustomTab) return;
    setCustomTabsDraft((prev) =>
      prev.map((t) => (t.id === activeCustomTab.id ? { ...t, title } : t))
    );
    setCustomTabStatus(null);
  };

  const updateSection = (
    sectionId: string,
    patch: Partial<{ title: string; contentHtml: string }>
  ) => {
    if (!activeCustomTab) return;
    const now = new Date().toISOString();
    setCustomTabsDraft((prev) =>
      prev.map((t) =>
        t.id === activeCustomTab.id
          ? {
              ...t,
              sections: t.sections.map((s) =>
                s.id === sectionId ? { ...s, ...patch, updatedAt: now } : s
              ),
            }
          : t
      )
    );
    setCustomTabStatus(null);
  };

  const removeSection = (sectionId: string) => {
    if (!activeCustomTab) return;
    setCustomTabsDraft((prev) =>
      prev.map((t) =>
        t.id === activeCustomTab.id
          ? { ...t, sections: t.sections.filter((s) => s.id !== sectionId) }
          : t
      )
    );
    setCustomTabStatus(null);
  };

  const deleteCustomTab = async (tabId: string) => {
    const nextTabs = customTabsDraft.filter((t) => t.id !== tabId);
    setDetailTab('overview');
    await saveCustomTabs(nextTabs, 'Záložka odstraněna.');
  };

  const handleAddAlert = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!patient || !alertDetail.trim()) return;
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

  const totalHistoryCount = visits.length + patientEvents.length;

  return (
    <SlideoutDrawer
      open={Boolean(patient)}
      title={patient ? patient.name : ''}
      subtitle={
        patient
          ? `${patient.speciesName}${patient.breed ? ` · ${patient.breed}` : ''}${
              patient.latinName ? ` (${patient.latinName})` : ''
            }`
          : undefined
      }
      width={640}
      onClose={onClose}
      footer={
        patient && (
          <>
            <Button variant="tertiary" onClick={onClose}>
              Zavřít
            </Button>
            <Button variant="secondary" onClick={() => window.print()}>
              Vytisknout QR kartu
            </Button>
          </>
        )
      }
    >
      {patient && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <UnderlineTabs
            activeId={detailTab}
            onChange={(id) => {
              setDetailTab(id);
              setCustomTabStatus(null);
            }}
            tabs={[
              { id: 'overview', label: 'Přehled' },
              { id: 'notes', label: 'Poznámky' },
              { id: 'history', label: 'Historie', count: totalHistoryCount },
              ...customTabsDraft.map((t) => ({
                id: t.id,
                label: t.title || 'Bez názvu',
                count: t.sections.length > 0 ? t.sections.length : undefined,
              })),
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

          {creatingTab && (
            <Card title="Nová vlastní záložka">
              <form
                onSubmit={handleCreateCustomTab}
                style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
              >
                <Field label="Název záložky" required>
                  <Input
                    value={newTabTitle}
                    onChange={(e) => setNewTabTitle(e.target.value)}
                    placeholder="Např. Dieta, Kopyta, Rehabilitace, Fyzioterapie…"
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
          )}

          {detailTab === 'overview' && (
            <>
              <PatientQrCard patient={patient} ownerName={ownerName} />

              <Card
                tone={patient.clinicalAlerts.length > 0 ? 'cream' : undefined}
                title="Klinická upozornění a alergie"
                action={
                  <Button
                    type="button"
                    variant="tertiary"
                    size="sm"
                    onClick={() => setAddingAlert((v) => !v)}
                  >
                    {addingAlert ? 'Skrýt' : '+ Přidat upozornění'}
                  </Button>
                }
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {patient.clinicalAlerts.length > 0 ? (
                    patient.clinicalAlerts.map((a) => (
                      <div
                        key={a.id}
                        className={`vet-badge ${a.severity === 'high' ? 'vet-badge-danger' : 'vet-badge-warning'}`}
                        style={{ borderRadius: 10, padding: '8px 12px', whiteSpace: 'normal' }}
                      >
                        <strong>{a.label}:</strong> {a.detail}
                      </div>
                    ))
                  ) : (
                    <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>
                      Bez zaznamenaných alergií či bezpečnostních upozornění.
                    </div>
                  )}

                  {addingAlert && (
                    <form
                      onSubmit={handleAddAlert}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 12,
                        paddingTop: 10,
                        borderTop: '1px solid var(--vet-border-subtle)',
                      }}
                    >
                      <Field label="Typ upozornění">
                        <Select
                          value={alertLabel}
                          onChange={(e) => setAlertLabel(e.target.value)}
                        >
                          <option value="Povaha / upozornění">Povaha / upozornění</option>
                          <option value="Alergie">Alergie</option>
                          <option value="Chronické onemocnění">Chronické onemocnění</option>
                          <option value="Anestezie / medikace">Anestezie / medikace</option>
                        </Select>
                      </Field>
                      <Field label="Závažnost">
                        <Select
                          value={alertSeverity}
                          onChange={(e) =>
                            setAlertSeverity(e.target.value as 'high' | 'medium')
                          }
                        >
                          <option value="medium">Střední</option>
                          <option value="high">Vysoká (červená)</option>
                        </Select>
                      </Field>
                      <Field label="Detail" required>
                        <Input
                          value={alertDetail}
                          onChange={(e) => setAlertDetail(e.target.value)}
                          placeholder="Např. Bojácný u ošetření, nutný náhubek"
                          required
                        />
                      </Field>
                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                        <Button type="submit" size="sm" disabled={savingAlert}>
                          {savingAlert ? 'Ukládám…' : 'Uložit upozornění'}
                        </Button>
                      </div>
                    </form>
                  )}
                </div>
              </Card>

              <Card title="Identifikace, majitel a taxonomie ITIS">
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, fontSize: 14.5 }}>
                  <div>
                    <div style={{ color: 'var(--vet-text-muted)', fontSize: 13 }}>Interní UID</div>
                    <strong className="tabular-nums">{patient.uid}</strong>
                  </div>
                  <div>
                    <div style={{ color: 'var(--vet-text-muted)', fontSize: 13 }}>Majitel / chovatel</div>
                    <strong>{ownerName ?? '—'}</strong>
                  </div>
                  <div>
                    <div style={{ color: 'var(--vet-text-muted)', fontSize: 13 }}>Kategorie</div>
                    <strong>{CATEGORY_LABELS[patient.category]}</strong>
                  </div>
                  <div>
                    <div style={{ color: 'var(--vet-text-muted)', fontSize: 13 }}>Čeleď / ITIS TSN</div>
                    <strong className="tabular-nums">
                      {patient.familyName ?? '—'} ({patient.itisTsn ?? '—'})
                    </strong>
                  </div>
                  {patient.breed && (
                    <div>
                      <div style={{ color: 'var(--vet-text-muted)', fontSize: 13 }}>Plemeno / varianta</div>
                      <strong>{patient.breed}</strong>
                    </div>
                  )}
                  {patient.isGroup && (
                    <div>
                      <div style={{ color: 'var(--vet-text-muted)', fontSize: 13 }}>Skupinová karta</div>
                      <strong>{patient.animalCount ?? 'Neuvedený počet'} ks</strong>
                    </div>
                  )}
                  <div style={{ gridColumn: '1 / -1' }}>
                    <div style={{ color: 'var(--vet-text-muted)', fontSize: 13 }}>Externí čísla (čip / známka / UELN)</div>
                    <div>
                      {patient.externalIds.length > 0
                        ? patient.externalIds
                            .map((e) => `${formatExternalIdType(e.type)}: ${e.value}`)
                            .join(' · ')
                        : 'Zatím bez čipu nebo známky'}
                    </div>
                  </div>
                  {patient.wildlifeOriginNote && (
                    <div style={{ gridColumn: '1 / -1' }}>
                      <div style={{ color: 'var(--vet-text-muted)', fontSize: 13 }}>Místo a okolnosti nálezu</div>
                      <div>{applyCzechTypography(patient.wildlifeOriginNote)}</div>
                    </div>
                  )}
                </div>
              </Card>

              {patient.ownerHistory.length > 0 && (
                <Card title="Historie majitelů">
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 14 }}>
                    {patient.ownerHistory.map((h, idx) => (
                      <div
                        key={`${h.clientId}-${idx}`}
                        style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}
                      >
                        <strong>{h.clientName}</strong>
                        <span style={{ color: 'var(--vet-text-muted)' }}>
                          od {formatDateCz(h.fromDate)}
                          {h.toDate ? ` do ${formatDateCz(h.toDate)}` : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                </Card>
              )}
            </>
          )}

          {detailTab === 'notes' && (
            <Card
              title="Poznámky ke zvířeti"
              subtitle="Podporuje formátování, diktování hlasem i „/“ příkazy (nadpis, úkol, tabulka, upozornění)."
              action={
                <Button
                  type="button"
                  variant={notesDirty ? 'primary' : 'secondary'}
                  size="sm"
                  disabled={savingNote || !notesDirty}
                  onClick={saveNotes}
                >
                  {savingNote ? 'Ukládám…' : 'Uložit poznámky'}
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
                  minHeight={220}
                  placeholder="Napište poznámku ke zvířeti nebo stiskněte „/“ pro vložení nadpisu, úkolu, tabulky…"
                />
                {noteStatus && (
                  <div style={{ fontSize: 13, color: 'var(--vet-forest)', fontWeight: 600 }}>
                    {noteStatus}
                  </div>
                )}
              </div>
            </Card>
          )}

          {detailTab === 'history' && (
            <>
              <Card
                title="Klinická historie návštěv"
                action={
                  m01Enabled ? (
                    <Button type="button" variant="secondary" size="sm" onClick={onOpenVisits}>
                      Otevřít Návštěvy
                    </Button>
                  ) : undefined
                }
              >
                {!m01Enabled ? (
                  <div style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>
                    Modul Klinická dokumentace (M01) je momentálně vypnutý v Nastavení.
                  </div>
                ) : loadingVisits ? (
                  <div style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>
                    Načítám historii návštěv…
                  </div>
                ) : visits.length === 0 ? (
                  <div style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>
                    Toto zvíře zatím nemá žádnou evidovanou návštěvu.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                    {visits.map((v) => (
                      <div
                        key={v.id}
                        style={{
                          padding: 12,
                          borderRadius: 10,
                          border: '1px solid var(--vet-border)',
                          background: 'var(--vet-surface)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 8,
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 8,
                            flexWrap: 'wrap',
                          }}
                        >
                          <div>
                            <strong>{formatDateCz(v.visitDate)}</strong>
                            <span style={{ color: 'var(--vet-text-muted)', fontSize: 13, marginLeft: 8 }}>
                              {v.visitNumber}
                            </span>
                          </div>
                          <Badge tone={v.status === 'completed' ? 'success' : 'info'}>
                            {formatVisitStatus(v.status)}
                          </Badge>
                        </div>

                        {v.diagnosisText && (
                          <div style={{ fontSize: 14 }}>
                            <strong>Diagnóza:</strong> {applyCzechTypography(v.diagnosisText)}
                          </div>
                        )}
                        {v.anamnesis && (
                          <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>
                            <strong>Anamnéza:</strong> {applyCzechTypography(v.anamnesis)}
                          </div>
                        )}
                        {v.clinicalFindings && (
                          <div style={{ fontSize: 13.5 }}>
                            <strong>Nález:</strong> {applyCzechTypography(v.clinicalFindings)}
                          </div>
                        )}
                        {v.prescriptions.length > 0 && (
                          <div style={{ fontSize: 13.5, display: 'flex', flexDirection: 'column', gap: 4 }}>
                            <strong>Léčiva:</strong>
                            {v.prescriptions.map((rx) => (
                              <div key={rx.id} style={{ paddingLeft: 10, color: 'var(--vet-text)' }}>
                                • {rx.medicineName}
                                {rx.dosage ? ` — ${rx.dosage}` : ''}
                                {rx.frequency ? `, ${rx.frequency}` : ''}
                                {rx.duration ? ` (${rx.duration})` : ''}
                                {rx.nextReviewDate ? ` · kontrola ${formatDateCz(rx.nextReviewDate)}` : ''}
                              </div>
                            ))}
                          </div>
                        )}
                        {v.clientInstructions && (
                          <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>
                            <strong>Pokyny majiteli:</strong> {applyCzechTypography(v.clientInstructions)}
                          </div>
                        )}
                        {v.privateNotes && (
                          <div
                            style={{
                              fontSize: 13,
                              padding: '6px 10px',
                              borderRadius: 8,
                              background: 'var(--vet-cream)',
                              color: 'var(--vet-text-muted)',
                            }}
                          >
                            <strong>Interní poznámka:</strong> {applyCzechTypography(v.privateNotes)}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card title="Plánované a proběhlé termíny v kalendáři">
                {patientEvents.length === 0 ? (
                  <div style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>
                    Žádné navázané události v kalendáři.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {patientEvents.map((ev) => (
                      <div
                        key={ev.id}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: 10,
                          paddingBottom: 8,
                          borderBottom: '1px solid var(--vet-border-subtle)',
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 600, fontSize: 14 }}>{ev.title}</div>
                          <div style={{ fontSize: 13, color: 'var(--vet-text-muted)' }}>
                            {formatDateCz(ev.startAt)} · {formatCalendarLayer(ev.layer)}
                          </div>
                        </div>
                        <Badge tone={ev.status === 'completed' ? 'success' : 'info'}>
                          {formatCalendarStatus(ev.status)}
                        </Badge>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </>
          )}

          {activeCustomTab && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <Card
                title="Nastavení záložky"
                action={
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={addSectionToActiveTab}
                    >
                      + Přidat pole
                    </Button>
                    <Button
                      type="button"
                      variant={customTabsDirty ? 'primary' : 'secondary'}
                      size="sm"
                      disabled={savingCustomTab || !customTabsDirty}
                      onClick={() => saveCustomTabs()}
                    >
                      {savingCustomTab ? 'Ukládám…' : 'Uložit záložku'}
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
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <Field label="Název záložky">
                    <Input
                      value={activeCustomTab.title}
                      onChange={(e) => updateActiveTabTitle(e.target.value)}
                      placeholder="Název vlastní záložky"
                    />
                  </Field>
                  {customTabStatus && (
                    <div style={{ fontSize: 13, color: 'var(--vet-forest)', fontWeight: 600 }}>
                      {customTabStatus}
                    </div>
                  )}
                </div>
              </Card>

              {activeCustomTab.sections.map((sec) => (
                <Card
                  key={sec.id}
                  title={sec.title.trim() || 'Textové pole'}
                  action={
                    <Button
                      type="button"
                      variant="tertiary"
                      size="sm"
                      title="Odstranit toto pole"
                      onClick={() => removeSection(sec.id)}
                    >
                      <Trash2 size={14} />
                    </Button>
                  }
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                    <Field label="Nadpis pole">
                      <Input
                        value={sec.title}
                        onChange={(e) => updateSection(sec.id, { title: e.target.value })}
                        placeholder="Nadpis dle vlastního uvážení…"
                      />
                    </Field>
                    <Field label="Obsah (stiskněte „/“ pro bloky a příkazy)">
                      <RichTextSlashEditor
                        value={sec.contentHtml}
                        onChange={(html) => updateSection(sec.id, { contentHtml: html })}
                        minHeight={150}
                      />
                    </Field>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}
    </SlideoutDrawer>
  );
};
