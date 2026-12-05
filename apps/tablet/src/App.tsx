import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LogOut, Search, Stethoscope } from 'lucide-react';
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
  formatExternalIdType,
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
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', background: 'var(--vet-bg)' }}>
      <header
        style={{
          height: 56,
          background: 'var(--vet-surface)',
          borderBottom: '1px solid var(--vet-border)',
          padding: '0 24px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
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
          <strong className="vet-heading" style={{ fontSize: 16 }}>
            Vet360 Tablet · Terénní vyšetření
          </strong>
        </div>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <OfflineStatusBar online={online} pendingCount={0} />
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              localStorage.removeItem(TOKEN_KEY);
              setToken(null);
            }}
          >
            <LogOut size={14} /> Odhlásit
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
            borderRight: '2px solid var(--vet-sidebar-border)',
            background: 'var(--vet-sidebar-bg)',
            padding: 16,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
            overflowY: 'auto',
          }}
        >
          <div className="vet-search-wrap" style={{ width: '100%', marginBottom: 6 }}>
            <span className="vet-search-icon">
              <Search size={16} />
            </span>
            <input
              type="search"
              className="vet-input vet-search-input"
              placeholder="Hledat pacienta, UID nebo majitele…"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </div>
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
                  padding: '12px 14px',
                  borderRadius: 14,
                  border: active ? '1px solid var(--vet-sidebar-border)' : '1px solid transparent',
                  background: active ? 'var(--vet-sidebar-active)' : '#ffffff',
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ fontSize: 15 }}>{p.name}</strong>
                  <span className="tabular-nums" style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>
                    {p.uid}
                  </span>
                </div>
                <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)', marginTop: 3 }}>
                  {p.speciesName} · {clientMap.get(p.clientId)?.displayName ?? ''}
                </div>
              </button>
            );
          })}
        </aside>

        <main style={{ padding: '28px 32px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 22 }}>
          {selected ? (
            <>
              <PatientQrCard
                patient={selected}
                ownerName={clientMap.get(selected.clientId)?.displayName}
              />

              <Card title="Taxonomie, identifikace a podmínky chovu">
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                  <div>
                    <div style={{ fontSize: 13, color: 'var(--vet-text-muted)' }}>Kategorie</div>
                    <strong>{CATEGORY_LABELS[selected.category]}</strong>
                  </div>
                  <div>
                    <div style={{ fontSize: 13, color: 'var(--vet-text-muted)' }}>Vědecký název (ITIS)</div>
                    <strong>
                      {selected.latinName ?? '—'} {selected.itisTsn ? `(TSN ${selected.itisTsn})` : ''}
                    </strong>
                  </div>
                  <div>
                    <div style={{ fontSize: 13, color: 'var(--vet-text-muted)' }}>Externí čísla</div>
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
                    <div>{applyCzechTypography(selected.husbandryNotes ?? 'Standardní chov')}</div>
                  </div>
                </div>
                {selected.clinicalAlerts.length > 0 && (
                  <div style={{ marginTop: 14, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {selected.clinicalAlerts.map((a) => (
                      <Badge key={a.id} tone={a.severity === 'high' ? 'danger' : 'warning'}>
                        {a.label}: {a.detail}
                      </Badge>
                    ))}
                  </div>
                )}
              </Card>

              <Card title="Elektronický podpis chovatele (souhlas se zákrokem / off-label)">
                <p style={{ marginTop: 0, fontSize: 14.5, color: 'var(--vet-text-muted)' }}>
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
                    borderRadius: 14,
                    background: 'var(--vet-surface-subtle)',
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
                    ctx.strokeStyle = '#1B1B1B';
                    const pt = getCoords(e);
                    ctx.lineTo(pt.x, pt.y);
                    ctx.stroke();
                  }}
                  onPointerUp={() => {
                    drawingRef.current = false;
                  }}
                />
                <div style={{ display: 'flex', gap: 12, marginTop: 14, alignItems: 'center' }}>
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
