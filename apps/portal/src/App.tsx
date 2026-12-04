import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  applyCzechTypography,
  SPECIES_TAXONOMY,
  type CalendarEvent,
  type Client,
  type Patient,
  type Practice,
  type PracticeModuleFlags,
  type User,
} from '@vet360/shared-domain';
import { DEFAULT_MODULE_FLAGS } from '@vet360/module-sdk';
import {
  Badge,
  Button,
  Card,
  createApiClient,
  Field,
  Input,
  LoginCard,
  PatientQrCard,
  Select,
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
  const [newName, setNewName] = useState('');
  const [speciesCode, setSpeciesCode] = useState('PES');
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
      const me = await api.get<{ user: User; practice: Practice; modules: PracticeModuleFlags }>('/api/v1/auth/me');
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

  const handlePrefillAnimal = async (e: React.FormEvent) => {
    e.preventDefault();
    const sp = SPECIES_TAXONOMY.find((s) => s.code === speciesCode) ?? SPECIES_TAXONOMY[0];
    await api.post('/api/v1/patients', {
      name: newName,
      category: sp.category,
      isFoodProducing: sp.defaultFoodProducing,
      speciesCode: sp.code,
      speciesName: sp.czechName,
      latinName: sp.latinName,
      familyName: sp.familyName,
    });
    setNewName('');
    setNotice('Karta nového zvířete byla předvyplněna. Paní veterinářka ji potvrdí při návštěvě.');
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
      setNotice('Žádost o výjezd byla odeslána paní veterinářce ke schválení.');
    } catch (err: any) {
      setNotice(err?.message ?? 'Nepodařilo se odeslat žádost.');
    }
  };

  if (!token || !user) {
    return (
      <LoginCard
        title="Vet360 · Klientský portál"
        subtitle="Přehled vašich zvířat, očkování, zpráv a termínů výjezdů"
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
          background: 'var(--vet-surface)',
          borderBottom: '1px solid var(--vet-border)',
          padding: '14px 24px',
        }}
      >
        <div
          style={{
            maxWidth: 1040,
            margin: '0 auto',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <div>
            <strong style={{ fontSize: '1.15em', color: 'var(--vet-accent)' }}>
              Klientský portál · {practice?.name ?? 'Vet360'}
            </strong>
            <div style={{ fontSize: '0.84em', color: 'var(--vet-text-muted)' }}>
              Přihlášený majitel: {client?.displayName ?? user.fullName}
            </div>
          </div>
          <Button
            variant="secondary"
            style={{ height: 36 }}
            onClick={() => {
              localStorage.removeItem(TOKEN_KEY);
              setToken(null);
            }}
          >
            Odhlásit se
          </Button>
        </div>
      </header>

      <main
        style={{
          maxWidth: 1040,
          margin: '0 auto',
          padding: 24,
          display: 'flex',
          flexDirection: 'column',
          gap: 20,
        }}
      >
        {notice && (
          <div className="vet-badge vet-badge-success" style={{ borderRadius: 10, padding: 12 }}>
            {notice}
          </div>
        )}

        <section>
          <h2 style={{ margin: '0 0 12px 0', fontSize: '1.2em' }}>Moje zvířata a QR průkazy</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 14 }}>
            {patients.map((p) => (
              <PatientQrCard key={p.id} patient={p} ownerName={client?.displayName} />
            ))}
          </div>
        </section>

        <Card title="Kalendář termínů a ochranných lhůt">
          {events.length === 0 ? (
            <div style={{ color: 'var(--vet-text-muted)' }}>Zatím žádné naplánované události.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {events.map((e) => (
                <div
                  key={e.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '10px 12px',
                    border: '1px solid var(--vet-border)',
                    borderRadius: 10,
                  }}
                >
                  <div>
                    <strong>{applyCzechTypography(e.title)}</strong>
                    <div style={{ fontSize: '0.85em', color: 'var(--vet-text-muted)' }}>
                      {e.startAt.slice(0, 10)} v {e.startAt.slice(11, 16)}
                    </div>
                  </div>
                  <Badge tone="info">{e.status}</Badge>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card title="Předvyplnit kartu nového zvířete před prvním výjezdem">
          <form onSubmit={handlePrefillAnimal} style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <div style={{ flex: '1 1 220px' }}>
              <Field label="Jméno zvířete">
                <Input
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Např. Max"
                  required
                />
              </Field>
            </div>
            <div style={{ flex: '1 1 220px' }}>
              <Field label="Druh">
                <Select value={speciesCode} onChange={(e) => setSpeciesCode(e.target.value)}>
                  {SPECIES_TAXONOMY.map((s) => (
                    <option key={s.code} value={s.code}>
                      {s.czechName}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <Button type="submit">Předvyplnit kartu</Button>
          </form>
        </Card>

        {modules.M02 && (
          <Card title="Požádat o výjezd paní veterinářky">
            <form onSubmit={handleRequestVisit} style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'end' }}>
              <div style={{ flex: '1 1 160px' }}>
                <Field label="Preferované datum">
                  <Input type="date" value={reqDate} onChange={(e) => setReqDate(e.target.value)} required />
                </Field>
              </div>
              <div style={{ flex: '1 1 160px' }}>
                <Field label="Naléhavost">
                  <Select value={reqPrio} onChange={(e) => setReqPrio(e.target.value as any)}>
                    <option value="normal">Běžné plánování</option>
                    <option value="today">Dnes</option>
                    <option value="urgent">Akutní stav</option>
                  </Select>
                </Field>
              </div>
              <div style={{ flex: '2 1 260px' }}>
                <Field label="Důvod výjezdu">
                  <Input value={reqReason} onChange={(e) => setReqReason(e.target.value)} placeholder="Např. očkování, kulhání…" required />
                </Field>
              </div>
              <Button type="submit">Odeslat žádost</Button>
            </form>
          </Card>
        )}
      </main>
    </div>
  );
};
