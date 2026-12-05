import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Bell, MapPin, Navigation, Phone, QrCode } from 'lucide-react';
import {
  applyCzechTypography,
  type CalendarEvent,
  type Client,
  type Patient,
  type User,
} from '@vet360/shared-domain';
import {
  createDefaultStorage,
  OutboxQueue,
  useOnlineStatus,
} from '@vet360/offline-sync';
import {
  Badge,
  Button,
  Card,
  createApiClient,
  Field,
  formatCalendarLayer,
  Input,
  LoginCard,
  MobileShell,
  PatientQrCard,
  Textarea,
} from '@vet360/ui';

const TOKEN_KEY = 'vet360_mobile_token';

export const App: React.FC = () => {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(TOKEN_KEY));
  const [user, setUser] = useState<User | null>(null);
  const [tab, setTab] = useState('route');
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [uidSearch, setUidSearch] = useState('');
  const [activePatient, setActivePatient] = useState<Patient | null>(null);
  const [fieldNote, setFieldNote] = useState('');
  const [pendingCount, setPendingCount] = useState(0);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const online = useOnlineStatus();
  const storage = useMemo(() => createDefaultStorage(), []);
  const outbox = useMemo(() => new OutboxQueue(storage, 'mobile'), [storage]);

  const api = useMemo(
    () =>
      createApiClient({
        baseUrl: (import.meta as any).env?.VITE_API_URL ?? 'http://localhost:3001',
        getToken: () => token,
      }),
    [token]
  );

  const loadAll = useCallback(async () => {
    const q = await outbox.list();
    setPendingCount(q.length);
    if (!token) return;
    try {
      const me = await api.get<{ user: User }>('/api/v1/auth/me');
      setUser(me.user);
      const [ev, cl, pa] = await Promise.all([
        api.get<{ events: CalendarEvent[] }>('/api/v1/calendar'),
        api.get<{ clients: Client[] }>('/api/v1/clients'),
        api.get<{ patients: Patient[] }>('/api/v1/patients'),
      ]);
      setEvents(ev.events);
      setClients(cl.clients);
      setPatients(pa.patients);
      await storage.setItem(
        'vet360:mobile:cache',
        JSON.stringify({ clients: cl.clients, patients: pa.patients })
      );
    } catch {
      const cached = await storage.getItem('vet360:mobile:cache');
      if (cached) {
        const parsed = JSON.parse(cached);
        setClients(parsed.clients ?? []);
        setPatients(parsed.patients ?? []);
      }
    }
  }, [api, outbox, storage, token]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleLogin = async (email: string, password: string) => {
    const res = await api.post<{ token: string }>('/api/v1/auth/login', {
      email,
      password,
      deviceLabel: 'mobile-field-pwa',
    });
    localStorage.setItem(TOKEN_KEY, res.token);
    setToken(res.token);
  };

  const handleSync = async () => {
    const res = await outbox.flush(async (mut) => {
      try {
        await api.post(mut.path, mut.body);
        return { ok: true, status: 201 };
      } catch (err: any) {
        return { ok: false, status: err?.status ?? 500, error: err?.message };
      }
    });
    setStatusNotice(`Synchronizováno: ${res.syncedCount}, zbývá: ${res.failedCount}`);
    await loadAll();
  };

  const handleQuickFind = (e: React.FormEvent) => {
    e.preventDefault();
    const term = uidSearch.trim().toLowerCase();
    const found = patients.find(
      (p) =>
        p.uid.toLowerCase() === term ||
        p.name.toLowerCase().includes(term) ||
        JSON.stringify(p.externalIds).toLowerCase().includes(term)
    );
    setActivePatient(found ?? null);
    if (!found) setStatusNotice('Pacient nenalezen v aktuálním seznamu.');
  };

  const handleSaveOfflineNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePatient || !fieldNote.trim()) return;
    const now = new Date();
    const payload = {
      layer: 'patient_timeline',
      title: `Terénní záznam: ${activePatient.name}`,
      description: fieldNote.trim(),
      startAt: now.toISOString(),
      endAt: new Date(now.getTime() + 30 * 60000).toISOString(),
      patientId: activePatient.id,
      clientId: activePatient.clientId,
    };

    if (online) {
      try {
        await api.post('/api/v1/calendar', payload);
        setStatusNotice('Záznam uložen na server.');
      } catch {
        await outbox.enqueue({ method: 'POST', path: '/api/v1/calendar', body: payload });
        setStatusNotice('Server nedostupný – uloženo do offline fronty.');
      }
    } else {
      await outbox.enqueue({ method: 'POST', path: '/api/v1/calendar', body: payload });
      setStatusNotice('Offline režim – uloženo bezpečně v mobilu.');
    }
    setFieldNote('');
    await loadAll();
  };

  if (!token || !user) {
    return (
      <LoginCard
        title="Vet360 Terén"
        subtitle="Mobilní terénní aplikace pro ovládání jednou rukou"
        onLogin={handleLogin}
      />
    );
  }

  const clientMap = new Map(clients.map((c) => [c.id, c]));
  const workStops = events.filter((e) => e.layer === 'vet_work');

  return (
    <MobileShell
      title="Vet360 Terén"
      navItems={[
        { id: 'route', label: 'Dnešní trasa', icon: <MapPin size={18} strokeWidth={1.7} /> },
        { id: 'scan', label: 'QR / Pacient', icon: <QrCode size={18} strokeWidth={1.7} /> },
        { id: 'alerts', label: 'Hlídání', icon: <Bell size={18} strokeWidth={1.7} /> },
      ]}
      activeId={tab}
      onNavigate={setTab}
      online={online}
      pendingCount={pendingCount}
      onSync={handleSync}
      onLogout={() => {
        localStorage.removeItem(TOKEN_KEY);
        setToken(null);
        setUser(null);
      }}
    >
      {statusNotice && (
        <Card tone="mint">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <span style={{ fontWeight: 600, fontSize: 14 }}>{statusNotice}</span>
            <Button variant="tertiary" size="sm" onClick={() => setStatusNotice(null)}>
              OK
            </Button>
          </div>
        </Card>
      )}

      {tab === 'route' && (
        <>
          {workStops.map((stop) => {
            const client = stop.clientId ? clientMap.get(stop.clientId) : undefined;
            return (
              <Card key={stop.id}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <strong className="tabular-nums vet-heading" style={{ fontSize: 18 }}>
                    {stop.startAt.slice(11, 16)}
                  </strong>
                  <Badge tone={stop.priority === 'urgent' ? 'danger' : 'info'}>
                    {stop.priority === 'urgent' ? 'Akutní výjezd' : 'Plánováno'}
                  </Badge>
                </div>
                <div style={{ fontWeight: 600, fontSize: 16 }}>
                  {applyCzechTypography(stop.title)}
                </div>
                {client && (
                  <div style={{ fontSize: 14, color: 'var(--vet-text-muted)', marginTop: 6 }}>
                    {client.displayName} · {client.billingAddress.city}
                    {client.arrivalNote && (
                      <div style={{ marginTop: 4 }}>{applyCzechTypography(client.arrivalNote)}</div>
                    )}
                  </div>
                )}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 14 }}>
                  {client?.gpsLat && client?.gpsLng ? (
                    <a
                      className="vet-btn vet-btn-primary"
                      style={{ height: 48 }}
                      href={`https://maps.google.com/?q=${client.gpsLat},${client.gpsLng}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <Navigation size={16} /> Navigovat
                    </a>
                  ) : (
                    <Button style={{ height: 48 }} disabled>
                      Bez GPS
                    </Button>
                  )}
                  {client?.phone ? (
                    <a
                      className="vet-btn vet-btn-secondary"
                      style={{ height: 48 }}
                      href={`tel:${client.phone}`}
                    >
                      <Phone size={16} /> Zavolat
                    </a>
                  ) : null}
                </div>
              </Card>
            );
          })}
        </>
      )}

      {tab === 'scan' && (
        <>
          <Card title="Rychlé načtení pacienta">
            <form onSubmit={handleQuickFind} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <Input
                value={uidSearch}
                onChange={(e) => setUidSearch(e.target.value)}
                placeholder="QR UID, číslo čipu nebo jméno (např. Bety)…"
                style={{ height: 48 }}
              />
              <Button type="submit" style={{ height: 48 }}>
                Otevřít kartu pacienta
              </Button>
            </form>
          </Card>

          {activePatient && (
            <>
              <PatientQrCard
                patient={activePatient}
                ownerName={clientMap.get(activePatient.clientId)?.displayName}
              />
              {activePatient.clinicalAlerts.length > 0 && (
                <Card tone="cream" title="Klinická upozornění">
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {activePatient.clinicalAlerts.map((a) => (
                      <div
                        key={a.id}
                        className={`vet-badge ${a.severity === 'high' ? 'vet-badge-danger' : 'vet-badge-warning'}`}
                        style={{ borderRadius: 10, padding: 10, whiteSpace: 'normal' }}
                      >
                        <strong>{a.label}:</strong> {a.detail}
                      </div>
                    ))}
                  </div>
                </Card>
              )}
              <Card title="Rychlý zápis v terénu">
                <form onSubmit={handleSaveOfflineNote} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <Field label="Poznámka z vyšetření (funguje i offline)">
                    <Textarea
                      rows={4}
                      value={fieldNote}
                      onChange={(e) => setFieldNote(e.target.value)}
                      placeholder="Teplota, nález, podaná injekce…"
                    />
                  </Field>
                  <Button type="submit" style={{ height: 48 }}>
                    Uložit záznam
                  </Button>
                </form>
              </Card>
            </>
          )}
        </>
      )}

      {tab === 'alerts' && (
        <>
          {events
            .filter((e) => e.status === 'alert')
            .map((a) => (
              <Card key={a.id} tone="cream">
                <Badge tone="warning">{formatCalendarLayer(a.layer)}</Badge>
                <div style={{ fontWeight: 600, marginTop: 8, fontSize: 15.5 }}>
                  {applyCzechTypography(a.title)}
                </div>
                <div style={{ fontSize: 14, color: 'var(--vet-text-muted)', marginTop: 4 }}>
                  {a.description}
                </div>
              </Card>
            ))}
        </>
      )}
    </MobileShell>
  );
};
