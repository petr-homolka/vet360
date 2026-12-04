import React, { useCallback, useEffect, useState } from 'react';
import {
  applyCzechTypography,
  type CalendarEvent,
  type CalendarLayer,
  type Client,
} from '@vet360/shared-domain';
import {
  Badge,
  Button,
  Card,
  DataTable,
  Field,
  Input,
  type createApiClient,
} from '@vet360/ui';
import type {
  RouteOptimizationResult,
  UnavailableDate,
  VisitRequest,
} from './types.js';

const LAYER_LABELS: Record<CalendarLayer, string> = {
  vet_work: '1. Můj pracovní kalendář',
  team: '2. Kolegové a tým',
  patient_timeline: '3. Časové osy zvířat',
  client_portal: '4. Klientský kalendář',
  inventory_expiry: '5. Sklad a expirace',
  legislation: '6. Legislativa a STK',
  mailorder: '7. Opakované zásilky',
  hospitalization: '8. Hospitalizace',
};

export const CalendarRoutesWorkspace: React.FC<{
  api: ReturnType<typeof createApiClient>;
  clients: Client[];
  calendar: CalendarEvent[];
  onRefreshCore: () => Promise<void>;
}> = ({ api, clients, calendar, onRefreshCore }) => {
  const [requests, setRequests] = useState<VisitRequest[]>([]);
  const [unavailable, setUnavailable] = useState<UnavailableDate[]>([]);
  const [route, setRoute] = useState<RouteOptimizationResult | null>(null);
  const [activeLayers, setActiveLayers] = useState<Record<CalendarLayer, boolean>>({
    vet_work: true,
    team: true,
    patient_timeline: true,
    client_portal: true,
    inventory_expiry: true,
    legislation: true,
    mailorder: true,
    hospitalization: false,
  });

  const [blockStart, setBlockStart] = useState('');
  const [blockEnd, setBlockEnd] = useState('');
  const [blockReason, setBlockReason] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const [reqRes, unRes] = await Promise.all([
      api.get<{ requests: VisitRequest[] }>('/api/v1/m02/visit-requests'),
      api.get<{ unavailable: UnavailableDate[] }>('/api/v1/m02/unavailable'),
    ]);
    setRequests(reqRes.requests);
    setUnavailable(unRes.unavailable);
  }, [api]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const clientMap = new Map(clients.map((c) => [c.id, c]));

  const handleDecision = async (id: string, status: 'approved' | 'rejected') => {
    await api.patch(`/api/v1/m02/visit-requests/${id}`, { status });
    setNotice(status === 'approved' ? 'Žádost o výjezd byla potvrzena a zapsána do kalendáře.' : 'Žádost byla odmítnuta.');
    await Promise.all([loadAll(), onRefreshCore()]);
  };

  const handleOptimizeRoute = async () => {
    const res = await api.post<RouteOptimizationResult>('/api/v1/m02/optimize-route', {});
    setRoute(res);
  };

  const handleAddUnavailable = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.post('/api/v1/m02/unavailable', {
      startDate: blockStart,
      endDate: blockEnd || blockStart,
      reason: blockReason || 'Dovolená / nedostupnost',
    });
    setBlockStart('');
    setBlockEnd('');
    setBlockReason('');
    await loadAll();
  };

  const handleDownloadIcs = async () => {
    const res = await api.get<{ ics: string }>('/api/v1/m02/calendar.ics');
    const blob = new Blob([res.ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'vet360-kalendar.ics';
    a.click();
    URL.revokeObjectURL(url);
  };

  const toggleLayer = (layer: CalendarLayer) =>
    setActiveLayers((prev) => ({ ...prev, [layer]: !prev[layer] }));

  const alertsOfDay = calendar.filter(
    (e) => e.status === 'alert' && activeLayers[e.layer]
  );
  const workGrid = calendar.filter(
    (e) => e.status !== 'alert' && activeLayers[e.layer]
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {notice && (
        <div className="vet-badge vet-badge-success" style={{ borderRadius: 10, padding: 10 }}>
          {notice}
        </div>
      )}

      <Card
        title="8 propojených vrstev kalendáře"
        action={
          <Button variant="secondary" style={{ height: 34 }} onClick={handleDownloadIcs}>
            Export do mobilu (.ics)
          </Button>
        }
      >
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
          {(Object.keys(LAYER_LABELS) as CalendarLayer[]).map((layer) => (
            <button
              key={layer}
              type="button"
              onClick={() => toggleLayer(layer)}
              className={`vet-btn ${activeLayers[layer] ? 'vet-btn-primary' : 'vet-btn-secondary'}`}
              style={{ height: 32, padding: '0 10px', fontSize: '0.8em' }}
            >
              {LAYER_LABELS[layer]}
            </button>
          ))}
        </div>

        {alertsOfDay.length > 0 && (
          <div style={{ marginBottom: 14, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontSize: '0.82em', fontWeight: 700, color: 'var(--vet-text-muted)' }}>
              HLÍDÁNÍ A ÚKOLY DNE (EXPIRACE, LEGISLATIVA, KONTROLY)
            </div>
            {alertsOfDay.map((a) => (
              <div
                key={a.id}
                style={{
                  padding: '8px 12px',
                  borderRadius: 8,
                  background: 'var(--vet-warning-soft)',
                  display: 'flex',
                  justifyContent: 'space-between',
                }}
              >
                <span>
                  <strong>{applyCzechTypography(a.title)}</strong> — {a.description}
                </span>
                <Badge tone="warning">{a.layer}</Badge>
              </div>
            ))}
          </div>
        )}

        <DataTable
          rows={workGrid}
          rowKey={(e) => e.id}
          columns={[
            {
              key: 'time',
              header: 'Čas / Přejezd',
              numeric: true,
              render: (e) => (
                <div>
                  <strong>{e.startAt.slice(11, 16)}–{e.endAt.slice(11, 16)}</strong>
                  {e.travelMinutesBefore ? (
                    <div style={{ fontSize: '0.8em', color: 'var(--vet-text-muted)' }}>
                      +{e.travelMinutesBefore} min cesta
                    </div>
                  ) : null}
                </div>
              ),
            },
            { key: 'title', header: 'Výjezd / Událost', render: (e) => applyCzechTypography(e.title) },
            { key: 'layer', header: 'Vrstva', render: (e) => <Badge tone="info">{e.layer}</Badge> },
            {
              key: 'prio',
              header: 'Priorita',
              render: (e) => (
                <Badge tone={e.priority === 'urgent' ? 'danger' : 'neutral'}>
                  {e.priority === 'urgent' ? 'Akutní' : e.priority ?? 'běžná'}
                </Badge>
              ),
            },
          ]}
        />
      </Card>

      <Card title="Schvalování žádostí o výjezd z Klientského portálu">
        <DataTable
          rows={requests}
          rowKey={(r) => r.id}
          columns={[
            {
              key: 'prio',
              header: 'Naléhavost',
              render: (r) => (
                <Badge tone={r.priority === 'urgent' ? 'danger' : r.priority === 'today' ? 'warning' : 'neutral'}>
                  {r.priority === 'urgent' ? 'AKUTNÍ' : r.priority === 'today' ? 'Dnes' : 'Běžné'}
                </Badge>
              ),
            },
            {
              key: 'client',
              header: 'Klient & Důvod',
              render: (r) => (
                <div>
                  <strong>{clientMap.get(r.clientId)?.displayName ?? r.clientId}</strong>
                  <div style={{ fontSize: '0.84em', color: 'var(--vet-text-muted)' }}>
                    {applyCzechTypography(r.reason)}
                  </div>
                </div>
              ),
            },
            { key: 'date', header: 'Požadované datum', numeric: true, render: (r) => r.preferredDate },
            { key: 'status', header: 'Stav', render: (r) => <Badge>{r.status}</Badge> },
            {
              key: 'actions',
              header: 'Rozhodnutí',
              render: (r) =>
                r.status === 'pending' ? (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <Button style={{ height: 32 }} onClick={() => handleDecision(r.id, 'approved')}>
                      Potvrdit
                    </Button>
                    <Button variant="secondary" style={{ height: 32 }} onClick={() => handleDecision(r.id, 'rejected')}>
                      Odmítnout
                    </Button>
                  </div>
                ) : (
                  'Vyřízeno'
                ),
            },
          ]}
        />
      </Card>

      <Card
        title="Optimalizace trasy výjezdů (OSRM + dělení výjezdného ve stáji)"
        action={<Button onClick={handleOptimizeRoute}>Spočítat optimální trasu dne</Button>}
      >
        {route ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', gap: 10 }}>
              <Badge tone="info">Zdroj: {route.source}</Badge>
              <Badge tone="success">Celkem: {route.totalKm} km · {route.totalMinutes} min jízdy</Badge>
            </div>
            <DataTable
              rows={route.stops}
              rowKey={(s) => s.id}
              columns={[
                { key: 'ord', header: '#', numeric: true, render: (s) => <strong>{s.order}.</strong> },
                { key: 'lbl', header: 'Zastávka', render: (s) => s.label },
                { key: 'km', header: 'Úsek (km)', numeric: true, render: (s) => `${s.distanceKmFromPrev} km` },
                { key: 'min', header: 'Čas', numeric: true, render: (s) => `${s.travelMinutesFromPrev} min` },
                {
                  key: 'share',
                  header: 'Podíl výjezdného',
                  numeric: true,
                  render: (s) => `${Math.round(s.sharedFeeFactor * 100)} %`,
                },
              ]}
            />
          </div>
        ) : (
          <div style={{ color: 'var(--vet-text-muted)' }}>
            Kliknutím spočítáte optimální pořadí dnešních zastávek z výchozí základny v Benešově.
          </div>
        )}
      </Card>

      <Card title="Blokace nedostupnosti (dovolená, školení, svátky)">
        <form onSubmit={handleAddUnavailable} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end', marginBottom: 12 }}>
          <Field label="Od">
            <Input type="date" value={blockStart} onChange={(e) => setBlockStart(e.target.value)} required />
          </Field>
          <Field label="Do">
            <Input type="date" value={blockEnd} onChange={(e) => setBlockEnd(e.target.value)} />
          </Field>
          <Field label="Důvod">
            <Input value={blockReason} onChange={(e) => setBlockReason(e.target.value)} placeholder="Např. Kongres KVL" />
          </Field>
          <Button type="submit">Zablokovat dny</Button>
        </form>
        {unavailable.length > 0 && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {unavailable.map((u) => (
              <Badge key={u.id} tone="warning">
                {u.startDate} – {u.endDate}: {u.reason}
              </Badge>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
};
