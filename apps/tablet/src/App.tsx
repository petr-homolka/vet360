import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  applyCzechTypography,
  CATEGORY_LABELS,
  type Client,
  type Patient,
  type User,
} from '@vet360/shared-domain';
import { useOnlineStatus } from '@vet360/offline-sync';
import {
  Badge,
  Button,
  Card,
  createApiClient,
  Input,
  LoginCard,
  OfflineStatusBar,
  PatientQrCard,
} from '@vet360/ui';

const TOKEN_KEY = 'vet360_tablet_token';

export const App: React.FC = () => {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(TOKEN_KEY));
  const [user, setUser] = useState<User | null>(null);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [filter, setFilter] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [signedMsg, setSignedMsg] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);

  const online = useOnlineStatus();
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
      const me = await api.get<{ user: User }>('/api/v1/auth/me');
      setUser(me.user);
      const [pRes, cRes] = await Promise.all([
        api.get<{ patients: Patient[] }>('/api/v1/patients'),
        api.get<{ clients: Client[] }>('/api/v1/clients'),
      ]);
      setPatients(pRes.patients);
      setClients(cRes.clients);
      if (pRes.patients.length > 0 && !selectedId) {
        setSelectedId(pRes.patients[0].id);
      }
    } catch {
      localStorage.removeItem(TOKEN_KEY);
      setToken(null);
    }
  }, [api, selectedId, token]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleLogin = async (email: string, password: string) => {
    const res = await api.post<{ token: string }>('/api/v1/auth/login', {
      email,
      password,
      deviceLabel: 'tablet-pwa',
    });
    localStorage.setItem(TOKEN_KEY, res.token);
    setToken(res.token);
  };

  const clearSignature = () => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    ctx?.clearRect(0, 0, c.width, c.height);
    setSignedMsg(null);
  };

  const getCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  if (!token || !user) {
    return (
      <LoginCard
        title="Vet360 Tablet"
        subtitle="Dvousloupcová karta pacienta a elektronický podpis chovatele"
        onLogin={handleLogin}
      />
    );
  }

  const clientMap = new Map(clients.map((c) => [c.id, c]));
  const filtered = patients.filter((p) =>
    [p.name, p.uid, p.speciesName, clientMap.get(p.clientId)?.displayName ?? '']
      .join(' ')
      .toLowerCase()
      .includes(filter.toLowerCase())
  );
  const selected = filtered.find((p) => p.id === selectedId) ?? filtered[0] ?? null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh' }}>
      <header
        style={{
          background: 'var(--vet-surface)',
          borderBottom: '1px solid var(--vet-border)',
          padding: '10px 18px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}
      >
        <strong style={{ color: 'var(--vet-accent)', fontSize: '1.1em' }}>
          Vet360 Tablet · Terénní vyšetření
        </strong>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <OfflineStatusBar online={online} pendingCount={0} />
          <Button
            variant="secondary"
            style={{ height: 34 }}
            onClick={() => {
              localStorage.removeItem(TOKEN_KEY);
              setToken(null);
            }}
          >
            Odhlásit
          </Button>
        </div>
      </header>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '340px 1fr',
          flex: 1,
          minHeight: 0,
        }}
      >
        <aside
          style={{
            borderRight: '1px solid var(--vet-border)',
            background: 'var(--vet-surface)',
            padding: 14,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            overflowY: 'auto',
          }}
        >
          <Input
            placeholder="Hledat pacienta, UID nebo majitele…"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
          {filtered.map((p) => {
            const active = selected?.id === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setSelectedId(p.id);
                  clearSignature();
                }}
                style={{
                  textAlign: 'left',
                  padding: 12,
                  borderRadius: 'var(--vet-radius-md)',
                  border: active ? '2px solid var(--vet-accent)' : '1px solid var(--vet-border)',
                  background: active ? 'var(--vet-accent-soft)' : 'var(--vet-surface)',
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong>{p.name}</strong>
                  <span className="tabular-nums" style={{ fontSize: '0.78em', color: 'var(--vet-text-muted)' }}>
                    {p.uid}
                  </span>
                </div>
                <div style={{ fontSize: '0.84em', color: 'var(--vet-text-muted)', marginTop: 2 }}>
                  {p.speciesName} · {clientMap.get(p.clientId)?.displayName ?? ''}
                </div>
              </button>
            );
          })}
        </aside>

        <main style={{ padding: 20, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
          {selected ? (
            <>
              <PatientQrCard
                patient={selected}
                ownerName={clientMap.get(selected.clientId)?.displayName}
              />

              <Card title="Taxonomie, identifikace a podmínky chovu">
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <div>
                    <div style={{ fontSize: '0.8em', color: 'var(--vet-text-muted)' }}>Kategorie</div>
                    <strong>{CATEGORY_LABELS[selected.category]}</strong>
                  </div>
                  <div>
                    <div style={{ fontSize: '0.8em', color: 'var(--vet-text-muted)' }}>Vědecký název (ITIS)</div>
                    <strong>
                      {selected.latinName ?? '—'} {selected.itisTsn ? `(TSN ${selected.itisTsn})` : ''}
                    </strong>
                  </div>
                  <div>
                    <div style={{ fontSize: '0.8em', color: 'var(--vet-text-muted)' }}>Externí čísla</div>
                    <div>
                      {selected.externalIds.length > 0
                        ? selected.externalIds.map((e) => `${e.type}: ${e.value}`).join(', ')
                        : 'Bez čipu / známky'}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: '0.8em', color: 'var(--vet-text-muted)' }}>Chov / ustájení</div>
                    <div>{applyCzechTypography(selected.husbandryNotes ?? 'Standardní chov')}</div>
                  </div>
                </div>
                {selected.clinicalAlerts.length > 0 && (
                  <div style={{ marginTop: 12, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {selected.clinicalAlerts.map((a) => (
                      <Badge key={a.id} tone={a.severity === 'high' ? 'danger' : 'warning'}>
                        {a.label}: {a.detail}
                      </Badge>
                    ))}
                  </div>
                )}
              </Card>

              <Card title="Elektronický podpis chovatele (souhlas se zákrokem / off-label)">
                <p style={{ marginTop: 0, fontSize: '0.9em', color: 'var(--vet-text-muted)' }}>
                  {applyCzechTypography(
                    'Majitel nebo pověřená osoba svým podpisem potvrzuje poučení o průběhu zákroku a případných ochranných lhůtách.'
                  )}
                </p>
                <canvas
                  ref={canvasRef}
                  width={560}
                  height={160}
                  style={{
                    border: '1px dashed var(--vet-border-strong)',
                    borderRadius: 10,
                    background: '#FFFFFF',
                    touchAction: 'none',
                    maxWidth: '100%',
                  }}
                  onPointerDown={(e) => {
                    drawingRef.current = true;
                    const ctx = e.currentTarget.getContext('2d');
                    const pt = getCoords(e);
                    ctx?.beginPath();
                    ctx?.moveTo(pt.x, pt.y);
                  }}
                  onPointerMove={(e) => {
                    if (!drawingRef.current) return;
                    const ctx = e.currentTarget.getContext('2d');
                    if (!ctx) return;
                    ctx.lineWidth = 2.5;
                    ctx.strokeStyle = '#15201C';
                    const pt = getCoords(e);
                    ctx.lineTo(pt.x, pt.y);
                    ctx.stroke();
                  }}
                  onPointerUp={() => {
                    drawingRef.current = false;
                  }}
                />
                <div style={{ display: 'flex', gap: 10, marginTop: 10, alignItems: 'center' }}>
                  <Button
                    onClick={() =>
                      setSignedMsg(
                        `Podpis potvrzen (${new Date().toLocaleTimeString('cs-CZ')})`
                      )
                    }
                  >
                    Potvrdit podpis
                  </Button>
                  <Button variant="secondary" onClick={clearSignature}>
                    Vymazat
                  </Button>
                  {signedMsg && <Badge tone="success">{signedMsg}</Badge>}
                </div>
              </Card>
            </>
          ) : (
            <Card>Vyberte pacienta ze seznamu vlevo.</Card>
          )}
        </main>
      </div>
    </div>
  );
};
