import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  applyCzechTypography,
  CATEGORY_LABELS,
  formatCzk,
  SPECIES_TAXONOMY,
  type CalendarEvent,
  type CatalogItem,
  type Client,
  type ModuleId,
  type Patient,
  type Practice,
  type PracticeModuleFlags,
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
  Badge,
  Button,
  Card,
  createApiClient,
  DataTable,
  Field,
  Input,
  LoginCard,
  Modal,
  PatientQrCard,
  Select,
  SidebarLayout,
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
  const [clients, setClients] = useState<Client[]>([]);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [calendar, setCalendar] = useState<CalendarEvent[]>([]);
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null);

  const [uskvblQuery, setUskvblQuery] = useState('');
  const [uskvblResults, setUskvblResults] = useState<any[]>([]);
  const [clientModalOpen, setClientModalOpen] = useState(false);
  const [patientModalOpen, setPatientModalOpen] = useState(false);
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
    const filename = kind === 'html' ? 'prohlizec.html' : `vet360-zaloha-${new Date().toISOString().slice(0, 10)}.json`;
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
    { id: 'dashboard', label: 'Přehled dne' },
    ...(modules.M01 ? [{ id: 'm01', label: 'Klinické návštěvy' }] : []),
    ...(modules.M02 ? [{ id: 'm02', label: 'Kalendáře & Trasy' }] : []),
    ...(modules.M03 ? [{ id: 'm03', label: 'Sklad léčiv & Auto' }] : []),
    ...(modules.M04 ? [{ id: 'm04', label: 'Doklady & EET 2.0' }] : []),
    ...(modules.M11 ? [{ id: 'm11', label: 'AI asistent' }] : []),
    { id: 'clients', label: 'Klienti a farmy', badge: clients.length },
    { id: 'patients', label: 'Katalog zvířat', badge: patients.length },
    { id: 'catalog', label: 'Ceník & ÚSKVBL', badge: catalog.length },
    { id: 'settings', label: 'Moduly & Záloha' },
  ];

  const clientMap = new Map(clients.map((c) => [c.id, c]));

  return (
    <SidebarLayout
      appTitle="Vet360 Desktop"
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
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 14 }}>
            <Card>
              <div style={{ fontSize: '0.82em', color: 'var(--vet-text-muted)' }}>Klienti a farmy</div>
              <div className="tabular-nums" style={{ fontSize: '1.9em', fontWeight: 800 }}>
                {clients.length}
              </div>
            </Card>
            <Card>
              <div style={{ fontSize: '0.82em', color: 'var(--vet-text-muted)' }}>Evidovaná zvířata / skupiny</div>
              <div className="tabular-nums" style={{ fontSize: '1.9em', fontWeight: 800 }}>
                {patients.length}
              </div>
            </Card>
            <Card>
              <div style={{ fontSize: '0.82em', color: 'var(--vet-text-muted)' }}>Hlídací události dne</div>
              <div className="tabular-nums" style={{ fontSize: '1.9em', fontWeight: 800, color: 'var(--vet-warning)' }}>
                {calendar.filter((e) => e.status === 'alert').length}
              </div>
            </Card>
            <Card>
              <div style={{ fontSize: '0.82em', color: 'var(--vet-text-muted)' }}>Aktivní moduly</div>
              <div className="tabular-nums" style={{ fontSize: '1.9em', fontWeight: 800, color: 'var(--vet-accent)' }}>
                {Object.values(modules).filter(Boolean).length} / 13
              </div>
            </Card>
          </div>

          <Card title="Hlídání a události dne (kalendářové vrstvy)">
            <DataTable
              rows={calendar}
              rowKey={(e) => e.id}
              columns={[
                {
                  key: 'layer',
                  header: 'Vrstva',
                  render: (e) => <Badge tone={e.status === 'alert' ? 'warning' : 'info'}>{e.layer}</Badge>,
                },
                {
                  key: 'title',
                  header: 'Událost',
                  render: (e) => (
                    <div>
                      <strong>{applyCzechTypography(e.title)}</strong>
                      {e.description && (
                        <div style={{ fontSize: '0.84em', color: 'var(--vet-text-muted)' }}>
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
                  render: (e) =>
                    e.priority === 'urgent' ? (
                      <Badge tone="danger">Akutní</Badge>
                    ) : (
                      <Badge tone="neutral">{e.priority ?? 'běžná'}</Badge>
                    ),
                },
              ]}
            />
          </Card>
        </div>
      )}

      {tab === 'm01' && modules.M01 && <VisitsWorkspace api={api} patients={patients} />}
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
        <BillingWorkspace api={api} clients={clients} patients={patients} catalog={catalog} />
      )}
      {tab === 'm11' && modules.M11 && <AiAssistantWorkspace api={api} patients={patients} />}

      {tab === 'clients' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h1 style={{ margin: 0, fontSize: '1.3em' }}>Klienti, stáje a farmy</h1>
            <Button onClick={() => setClientModalOpen(true)}>+ Nový klient</Button>
          </div>
          <DataTable
            rows={clients}
            rowKey={(c) => c.id}
            columns={[
              {
                key: 'name',
                header: 'Název / Jméno',
                render: (c) => (
                  <div>
                    <strong>{c.displayName}</strong>
                    {c.arrivalNote && (
                      <div style={{ fontSize: '0.82em', color: 'var(--vet-text-muted)' }}>
                        {applyCzechTypography(c.arrivalNote)}
                      </div>
                    )}
                  </div>
                ),
              },
              { key: 'type', header: 'Typ', render: (c) => <Badge>{c.type}</Badge> },
              {
                key: 'ids',
                header: 'IČO / Hospodářství',
                numeric: true,
                render: (c) => c.farmNumber || c.ico || '—',
              },
              { key: 'city', header: 'Obec', render: (c) => c.billingAddress.city },
              { key: 'phone', header: 'Telefon', numeric: true, render: (c) => c.phone },
            ]}
          />
        </div>
      )}

      {tab === 'patients' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h1 style={{ margin: 0, fontSize: '1.3em' }}>Katalog zvířat a skupin</h1>
            <Button onClick={() => setPatientModalOpen(true)}>+ Nový pacient</Button>
          </div>
          {selectedPatient && (
            <PatientQrCard
              patient={selectedPatient}
              ownerName={clientMap.get(selectedPatient.clientId)?.displayName}
              onPrint={() => window.print()}
            />
          )}
          <DataTable
            rows={patients}
            rowKey={(p) => p.id}
            onRowClick={(p) => setSelectedPatient(p)}
            columns={[
              { key: 'uid', header: 'Interní UID', numeric: true, render: (p) => <strong>{p.uid}</strong> },
              {
                key: 'name',
                header: 'Pacient / Druh',
                render: (p) => (
                  <div>
                    <strong>{p.name}</strong>
                    <div style={{ fontSize: '0.82em', color: 'var(--vet-text-muted)' }}>
                      {p.speciesName} {p.latinName ? `(${p.latinName})` : ''}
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
                header: 'Potravinové',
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
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <Card title="Vyhledání v oficiálním českém registru veterinárních léčiv ÚSKVBL">
            <form onSubmit={handleSearchUskvbl} style={{ display: 'flex', gap: 10 }}>
              <Input
                placeholder="Zadejte název léku, účinnou látku nebo reg. číslo (např. Melox, Buscopan, Amox)…"
                value={uskvblQuery}
                onChange={(e) => setUskvblQuery(e.target.value)}
              />
              <Button type="submit">Hledat v ÚSKVBL</Button>
            </form>
            {uskvblResults.length > 0 && (
              <div style={{ marginTop: 14 }}>
                <DataTable
                  rows={uskvblResults}
                  rowKey={(r) => r.preparationId}
                  columns={[
                    {
                      key: 'name',
                      header: 'Přípravek ÚSKVBL',
                      render: (r) => (
                        <div>
                          <strong>{r.name}</strong>
                          <div style={{ fontSize: '0.8em', color: 'var(--vet-text-muted)' }}>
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
                      header: 'Stav',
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
          </Card>

          <Card title="Ceník praxe (odděleně výjezd, výkony, materiál a léčiva)">
            <DataTable
              rows={catalog}
              rowKey={(i) => i.id}
              columns={[
                { key: 'code', header: 'Kód', numeric: true, render: (i) => i.code },
                { key: 'name', header: 'Položka', render: (i) => i.name },
                { key: 'type', header: 'Typ', render: (i) => <Badge>{i.itemType}</Badge> },
                {
                  key: 'price',
                  header: 'Cena bez DPH',
                  numeric: true,
                  render: (i) => formatCzk(i.unitPriceNet),
                },
                { key: 'vat', header: 'DPH', numeric: true, render: (i) => `${i.vatRate} %` },
              ]}
            />
          </Card>
        </div>
      )}

      {tab === 'settings' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <Card title="Záloha praxe a krizová nezávislost (Vet360 LITE)">
            <p style={{ marginTop: 0, color: 'var(--vet-text-muted)' }}>
              {applyCzechTypography(
                'Stáhněte si kdykoliv kompletní data praxe v otevřeném formátu JSON nebo samostatný nouzový prohlížeč prohlizec.html, který funguje v notebooku bez internetu a bez serveru.'
              )}
            </p>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <Button onClick={() => handleDownloadBackup('html')}>
                Stáhnout nouzový prohlizec.html
              </Button>
              <Button variant="secondary" onClick={() => handleDownloadBackup('json')}>
                Stáhnout úplný export JSON
              </Button>
              <Button
                variant="danger"
                onClick={async () => {
                  await api.post('/api/v1/auth/revoke-all', {});
                  await handleLogout();
                }}
              >
                Vzdáleně odhlásit všechna zařízení
              </Button>
            </div>
          </Card>

          <Card title="Stavebnice nezávislých modulů (zapnout / vypnout)">
            <DataTable
              rows={Object.keys(MODULE_DESCRIPTIONS) as ModuleId[]}
              rowKey={(id) => id}
              columns={[
                { key: 'id', header: 'Modul', numeric: true, render: (id) => <strong>{id}</strong> },
                {
                  key: 'name',
                  header: 'Název a účel',
                  render: (id) => (
                    <div>
                      <strong>{MODULE_DESCRIPTIONS[id].name}</strong>
                      <div style={{ fontSize: '0.84em', color: 'var(--vet-text-muted)' }}>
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
                      style={{ height: 32 }}
                      onClick={() => handleToggleModule(id)}
                    >
                      {modules[id] ? 'Vypnout' : 'Zapnout'}
                    </Button>
                  ),
                },
              ]}
            />
          </Card>
        </div>
      )}

      <NewClientModal
        open={clientModalOpen}
        onClose={() => setClientModalOpen(false)}
        api={api}
        onCreated={loadData}
      />
      <NewPatientModal
        open={patientModalOpen}
        onClose={() => setPatientModalOpen(false)}
        clients={clients}
        api={api}
        onCreated={loadData}
      />
    </SidebarLayout>
  );
};

const NewClientModal: React.FC<{
  open: boolean;
  onClose: () => void;
  api: ReturnType<typeof createApiClient>;
  onCreated: () => Promise<void>;
}> = ({ open, onClose, api, onCreated }) => {
  const [displayName, setDisplayName] = useState('');
  const [ico, setIco] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('');
  const [type, setType] = useState<'person' | 'company' | 'farm'>('person');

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
    <Modal open={open} title="Nový klient / chovatel" onClose={onClose}>
      <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <Field label="Typ subjektu">
          <Select value={type} onChange={(e) => setType(e.target.value as any)}>
            <option value="person">Fyzická osoba</option>
            <option value="company">Firma / Stáj</option>
            <option value="farm">Farma (ÚEHz)</option>
          </Select>
        </Field>
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
          <div style={{ flex: 1 }}>
            <Field label="IČO (volitelné – načte údaje z ARES 2)">
              <Input value={ico} onChange={(e) => setIco(e.target.value)} placeholder="8 číslic" />
            </Field>
          </div>
          <Button type="button" variant="secondary" onClick={lookupAres}>
            Načíst z ARES
          </Button>
        </div>
        <Field label="Jméno / Název">
          <Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} required />
        </Field>
        <Field label="Telefon">
          <Input value={phone} onChange={(e) => setPhone(e.target.value)} required />
        </Field>
        <Field label="Obec">
          <Input value={city} onChange={(e) => setCity(e.target.value)} />
        </Field>
        <Button type="submit">Uložit klienta</Button>
      </form>
    </Modal>
  );
};

const NewPatientModal: React.FC<{
  open: boolean;
  onClose: () => void;
  clients: Client[];
  api: ReturnType<typeof createApiClient>;
  onCreated: () => Promise<void>;
}> = ({ open, onClose, clients, api, onCreated }) => {
  const [clientId, setClientId] = useState(clients[0]?.id ?? '');
  const [name, setName] = useState('');
  const [speciesCode, setSpeciesCode] = useState('PES');
  const [isFoodProducing, setIsFoodProducing] = useState(false);

  useEffect(() => {
    if (!clientId && clients[0]) setClientId(clients[0].id);
  }, [clientId, clients]);

  const selectedSpecies = SPECIES_TAXONOMY.find((s) => s.code === speciesCode) ?? SPECIES_TAXONOMY[0];

  useEffect(() => {
    setIsFoodProducing(selectedSpecies.defaultFoodProducing);
  }, [selectedSpecies]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.post('/api/v1/patients', {
      clientId,
      name,
      category: selectedSpecies.category,
      isFoodProducing,
      equinePassportStatus:
        selectedSpecies.category === 'EQUINE'
          ? isFoodProducing
            ? 'FOOD_PRODUCING'
            : 'EXCLUDED_FROM_FOOD_CHAIN'
          : 'NOT_APPLICABLE',
      speciesCode: selectedSpecies.code,
      speciesName: selectedSpecies.czechName,
      latinName: selectedSpecies.latinName,
      familyName: selectedSpecies.familyName,
      itisTsn: selectedSpecies.itisTsn,
    });
    setName('');
    onClose();
    await onCreated();
  };

  return (
    <Modal open={open} title="Nový pacient (včetně ITIS taxonomie)" onClose={onClose}>
      <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <Field label="Majitel / Chovatel">
          <Select value={clientId} onChange={(e) => setClientId(e.target.value)} required>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.displayName}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Jméno zvířete nebo označení skupiny">
          <Input value={name} onChange={(e) => setName(e.target.value)} required />
        </Field>
        <Field label="Druh zvířete (katalog + ITIS)">
          <Select value={speciesCode} onChange={(e) => setSpeciesCode(e.target.value)}>
            {SPECIES_TAXONOMY.map((s) => (
              <option key={s.code} value={s.code}>
                {s.czechName} ({s.latinName})
              </option>
            ))}
          </Select>
        </Field>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
          <input
            type="checkbox"
            checked={isFoodProducing}
            onChange={(e) => setIsFoodProducing(e.target.checked)}
          />
          Potravinové zvíře (přísný režim léčiv a ochranných lhůt)
        </label>
        <Button type="submit">Vytvořit pacienta a vygenerovat UID + QR</Button>
      </form>
    </Modal>
  );
};
