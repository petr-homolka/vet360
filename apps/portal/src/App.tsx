import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Calendar, LogOut, Plus, Stethoscope } from 'lucide-react';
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
import {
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
  Input,
  LoginCard,
  PageHeader,
  PatientQrCard,
  Select,
  SlideoutDrawer,
} from '@vet360/ui';

const TOKEN_KEY = 'vet360_portal_token';

export const App: React.FC = () => {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(TOKEN_KEY));
  const [user, setUser] = useState<User | null>(null);
  const [practice, setPractice] = useState<Practice | null>(null);
  const [modules, setModules] = useState<PracticeModuleFlags>(DEFAULT_MODULE_FLAGS);
  const [client, setClient] = useState<Client | null>(null);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);

  const [prefillOpen, setPrefillOpen] = useState(false);
  const [requestOpen, setRequestOpen] = useState(false);

  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState<PatientCategory>('COMPANION');
  const [speciesText, setSpeciesText] = useState('Pes domácí');
  const [selectedSpeciesEntry, setSelectedSpeciesEntry] = useState<SpeciesTaxonomyEntry | undefined>(
    () => getSpeciesByCategory('COMPANION')[0]
  );
  const [newBreed, setNewBreed] = useState('');
  const [reqDate, setReqDate] = useState('2026-12-12');
  const [reqPrio, setReqPrio] = useState<'normal' | 'today' | 'urgent'>('normal');
  const [reqReason, setReqReason] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const api = useMemo(
    () =>
      createApiClient({
        baseUrl: (import.meta as any).env?.VITE_API_URL ?? 'http://localhost:3001',
        getToken: () => token,
      }),
    [token]
  );

  const loadData = useCallback(async () => {
    if (!token) return;
    try {
      const me = await api.get<{ user: User; practice: Practice; modules: PracticeModuleFlags }>(
        '/api/v1/auth/me'
      );
      setUser(me.user);
      setPractice(me.practice);
      setModules(me.modules);
      const [cRes, pRes, calRes] = await Promise.all([
        api.get<{ clients: Client[] }>('/api/v1/clients'),
        api.get<{ patients: Patient[] }>('/api/v1/patients'),
        api.get<{ events: CalendarEvent[] }>('/api/v1/calendar'),
      ]);
      setClient(cRes.clients[0] ?? null);
      setPatients(pRes.patients);
      setEvents(calRes.events);
    } catch {
      localStorage.removeItem(TOKEN_KEY);
      setToken(null);
    }
  }, [api, token]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleLogin = async (email: string, password: string) => {
    const res = await api.post<{ token: string }>('/api/v1/auth/login', {
      email,
      password,
      deviceLabel: 'client-portal',
    });
    localStorage.setItem(TOKEN_KEY, res.token);
    setToken(res.token);
  };

  const categorySpecies = useMemo(() => getSpeciesByCategory(newCategory), [newCategory]);
  const matchedPortalTaxonomy = useMemo(() => {
    if (selectedSpeciesEntry && selectedSpeciesEntry.category === newCategory) {
      return selectedSpeciesEntry;
    }
    const q = speciesText.trim().toLowerCase();
    return categorySpecies.find((s) => s.czechName.toLowerCase() === q);
  }, [categorySpecies, newCategory, selectedSpeciesEntry, speciesText]);

  const handleCategoryChange = (cat: PatientCategory) => {
    setNewCategory(cat);
    const first = getSpeciesByCategory(cat)[0];
    setSelectedSpeciesEntry(first);
    setSpeciesText(first?.czechName ?? '');
    setNewBreed('');
  };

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

  const portalSpeciesCode = matchedPortalTaxonomy?.code ?? '';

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

  const handlePrefillAnimal = async (e: React.FormEvent) => {
    e.preventDefault();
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
  };

  const handleRequestVisit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/api/v1/m02/visit-requests', {
        patientId: patients[0]?.id,
        preferredDate: reqDate,
        priority: reqPrio,
        reason: reqReason,
      });
      setReqReason('');
      setRequestOpen(false);
      setNotice('Žádost o výjezd byla odeslána paní veterinářce ke schválení.');
    } catch (err: any) {
      setNotice(err?.message ?? 'Nepodařilo se odeslat žádost.');
    }
  };

  if (!token || !user) {
    return (
      <LoginCard
        title="Vet360 · Klientský portál"
        subtitle="Přehled vašich pacientů, očkování, zpráv a termínů výjezdů"
        defaultEmail="klient@vet360.cz"
        defaultPassword="vet360-demo"
        onLogin={handleLogin}
      />
    );
  }

  return (
    <div style={{ minHeight: '100vh', background: 'var(--vet-bg)' }}>
      <header
        style={{
          height: 60,
          background: 'var(--vet-sidebar-bg)',
          borderBottom: '2px solid var(--vet-sidebar-border)',
          padding: '0 24px',
        }}
      >
        <div
          style={{
            maxWidth: 1120,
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
                width: 32,
                height: 32,
                borderRadius: 10,
                background: 'var(--vet-brand-green)',
                color: '#ffffff',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Stethoscope size={17} />
            </div>
            <div>
              <strong className="vet-heading" style={{ fontSize: 16 }}>
                Klientský portál · {practice?.name ?? 'Vet360'}
              </strong>
              <span style={{ fontSize: 13.5, color: 'var(--vet-text-muted)', marginLeft: 10 }}>
                {client?.displayName ?? user.fullName}
              </span>
            </div>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              localStorage.removeItem(TOKEN_KEY);
              setToken(null);
            }}
          >
            <LogOut size={14} /> Odhlásit se
          </Button>
        </div>
      </header>

      <main
        style={{
          maxWidth: 1120,
          margin: '0 auto',
          padding: '32px 24px 48px',
          display: 'flex',
          flexDirection: 'column',
          gap: 28,
        }}
      >
        <PageHeader
          title={`Vítejte, ${client?.displayName ?? user.fullName}`}
          subtitle="Přehled vašich pacientů, QR průkazů a nadcházejících termínů."
          actions={
            <>
              <Button variant="secondary" onClick={() => setPrefillOpen(true)}>
                <Plus size={16} /> Předvyplnit nového pacienta
              </Button>
              {modules.M02 && (
                <Button onClick={() => setRequestOpen(true)}>
                  <Calendar size={16} /> Požádat o výjezd
                </Button>
              )}
            </>
          }
        />

        {notice && (
          <Card tone="mint">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontWeight: 600, color: 'var(--vet-success)' }}>{notice}</span>
              <Button variant="tertiary" size="sm" onClick={() => setNotice(null)}>
                Skrýt
              </Button>
            </div>
          </Card>
        )}

        <section>
          <h2 style={{ margin: '0 0 16px 0', fontSize: '1.25rem', fontWeight: 600 }}>
            Moji pacienti a QR průkazy
          </h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 18 }}>
            {patients.map((p) => (
              <PatientQrCard key={p.id} patient={p} ownerName={client?.displayName} />
            ))}
          </div>
        </section>

        <section>
          <h2 style={{ margin: '0 0 16px 0', fontSize: '1.25rem', fontWeight: 600 }}>
            Kalendář termínů a ochranných lhůt
          </h2>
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
                key: 'when',
                header: 'Termín',
                numeric: true,
                render: (e) => `${formatDateCz(e.startAt)} v ${e.startAt.slice(11, 16)}`,
              },
              {
                key: 'status',
                header: 'Stav',
                render: (e) => <Badge tone="info">{formatCalendarStatus(e.status)}</Badge>,
              },
            ]}
          />
        </section>
      </main>

      <SlideoutDrawer
        open={prefillOpen}
        title="Předvyplnit kartu nového pacienta"
        subtitle="Údaje paní veterinářka zkontroluje a potvrdí při návštěvě."
        width={500}
        onClose={() => setPrefillOpen(false)}
        footer={
          <>
            <Button type="button" variant="tertiary" onClick={() => setPrefillOpen(false)}>
              Zrušit
            </Button>
            <Button type="submit" form="portal-prefill-form">
              Předvyplnit kartu
            </Button>
          </>
        }
      >
        <form
          id="portal-prefill-form"
          onSubmit={handlePrefillAnimal}
          style={{ display: 'flex', flexDirection: 'column', gap: 18 }}
        >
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
            <Button type="button" variant="tertiary" onClick={() => setRequestOpen(false)}>
              Zrušit
            </Button>
            <Button type="submit" form="portal-request-form">
              Odeslat žádost
            </Button>
          </>
        }
      >
        <form
          id="portal-request-form"
          onSubmit={handleRequestVisit}
          style={{ display: 'flex', flexDirection: 'column', gap: 18 }}
        >
          <Field label="Preferované datum">
            <DatePicker
              value={reqDate}
              onChange={setReqDate}
              required
            />
          </Field>
          <Field label="Naléhavost">
            <Select value={reqPrio} onChange={(e) => setReqPrio(e.target.value as any)}>
              <option value="normal">Běžné plánování</option>
              <option value="today">Dnes</option>
              <option value="urgent">Akutní stav</option>
            </Select>
          </Field>
          <Field label="Důvod výjezdu">
            <Input
              value={reqReason}
              onChange={(e) => setReqReason(e.target.value)}
              placeholder="Např. očkování, kulhání…"
              required
            />
          </Field>
        </form>
      </SlideoutDrawer>
    </div>
  );
};
