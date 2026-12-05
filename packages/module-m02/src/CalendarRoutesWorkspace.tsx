import React, { useCallback, useEffect, useState } from 'react';
import { CalendarOff, Download, Navigation } from 'lucide-react';
import {
  applyCzechTypography,
  type CalendarEvent,
  type CalendarLayer,
  type Client,
} from '@vet360/shared-domain';
import {
  AutocompleteInput,
  Badge,
  Button,
  Card,
  DataTable,
  DatePicker,
  Field,
  formatCalendarLayer,
  formatDateCz,
  formatPriority,
  formatRequestStatus,
  PageHeader,
  SlideoutDrawer,
  UnderlineTabs,
  type createApiClient,
} from '@vet360/ui';
import type {
  RouteOptimizationResult,
  UnavailableDate,
  VisitRequest,
} from './types.js';

const LAYER_LABELS: Record<CalendarLayer, string> = {
  vet_work: '1. Pracovní kalendář',
  team: '2. Tým',
  patient_timeline: '3. Zvířata',
  client_portal: '4. Klientský portál',
  inventory_expiry: '5. Sklad',
  legislation: '6. Legislativa',
  mailorder: '7. Zásilky',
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
  const [subTab, setSubTab] = useState<'calendar' | 'requests' | 'route' | 'unavailable'>('calendar');
  const [blockDrawerOpen, setBlockDrawerOpen] = useState(false);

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
    setNotice(
      status === 'approved'
        ? 'Žádost o výjezd byla potvrzena a zapsána do kalendáře.'
        : 'Žádost byla odmítnuta.'
    );
    await Promise.all([loadAll(), onRefreshCore()]);
  };

  const handleOptimizeRoute = async () => {
    const res = await api.post<RouteOptimizationResult>('/api/v1/m02/optimize-route', {});
    setRoute(res);
  };

  const handleAddUnavailable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!blockStart) return;
    await api.post('/api/v1/m02/unavailable', {
      startDate: blockStart,
      endDate: blockEnd || blockStart,
      reason: blockReason || 'Dovolená / nedostupnost',
    });
    setBlockStart('');
    setBlockEnd('');
    setBlockReason('');
    setBlockDrawerOpen(false);
    setNotice('Blokace nedostupnosti byla uložena.');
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

  const alertsOfDay = calendar.filter((e) => e.status === 'alert' && activeLayers[e.layer]);
  const workGrid = calendar.filter((e) => e.status !== 'alert' && activeLayers[e.layer]);
  const pendingReqCount = requests.filter((r) => r.status === 'pending').length;

  return (
    <div>
      <PageHeader
        title="Kalendáře & Trasy"
        subtitle="8 propojených vrstev kalendáře, žádosti o výjezd z portálu a OSRM optimalizace trasy."
        actions={
          <>
            <Button variant="secondary" onClick={handleDownloadIcs}>
              <Download size={16} /> Export .ics
            </Button>
            <Button onClick={() => setBlockDrawerOpen(true)}>
              <CalendarOff size={16} /> Blokovat volno
            </Button>
          </>
        }
      />

      {notice && (
        <div style={{ marginBottom: 20 }}>
          <Card tone="mint">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontWeight: 600, color: 'var(--vet-success)' }}>{notice}</span>
              <Button variant="tertiary" size="sm" onClick={() => setNotice(null)}>
                Skrýt
              </Button>
            </div>
          </Card>
        </div>
      )}

      <UnderlineTabs
        activeId={subTab}
        onChange={(id) => setSubTab(id as any)}
        tabs={[
          { id: 'calendar', label: 'Kalendář dne', count: workGrid.length + alertsOfDay.length },
          { id: 'requests', label: 'Žádosti o výjezd', count: pendingReqCount || undefined },
          { id: 'route', label: 'Optimalizace trasy (OSRM)' },
          { id: 'unavailable', label: 'Nedostupnost', count: unavailable.length },
        ]}
      />

      {subTab === 'calendar' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {(Object.keys(LAYER_LABELS) as CalendarLayer[]).map((layer) => {
              const active = activeLayers[layer];
              return (
                <button
                  key={layer}
                  type="button"
                  onClick={() => toggleLayer(layer)}
                  style={{
                    height: 34,
                    padding: '0 12px',
                    borderRadius: 12,
                    border: `1px solid ${active ? 'var(--vet-iris-border)' : 'var(--vet-border)'}`,
                    background: active ? 'var(--vet-iris-soft)' : 'var(--vet-surface)',
                    color: active ? 'var(--vet-iris)' : 'var(--vet-text-muted)',
                    fontWeight: active ? 600 : 500,
                    fontSize: 13.5,
                    fontFamily: 'inherit',
                    cursor: 'pointer',
                  }}
                >
                  {LAYER_LABELS[layer]}
                </button>
              );
            })}
          </div>

          {alertsOfDay.length > 0 && (
            <Card tone="cream" title="Hlídání a legislativa dne">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {alertsOfDay.map((a) => (
                  <div
                    key={a.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 12,
                      paddingBottom: 8,
                      borderBottom: '1px solid #ece6d2',
                    }}
                  >
                    <div>
                      <strong>{applyCzechTypography(a.title)}</strong>
                      {a.description && (
                        <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>
                          {applyCzechTypography(a.description)}
                        </div>
                      )}
                    </div>
                    <Badge tone="warning">{formatCalendarLayer(a.layer)}</Badge>
                  </div>
                ))}
              </div>
            </Card>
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
                    <strong>
                      {e.startAt.slice(11, 16)}–{e.endAt.slice(11, 16)}
                    </strong>
                    {e.travelMinutesBefore ? (
                      <div style={{ fontSize: 13, color: 'var(--vet-text-muted)' }}>
                        +{e.travelMinutesBefore} min přejezd
                      </div>
                    ) : null}
                  </div>
                ),
              },
              {
                key: 'title',
                header: 'Výjezd / Událost',
                render: (e) => (
                  <span style={{ fontWeight: 600 }}>{applyCzechTypography(e.title)}</span>
                ),
              },
              {
                key: 'layer',
                header: 'Vrstva',
                render: (e) => <Badge tone="info">{formatCalendarLayer(e.layer)}</Badge>,
              },
              {
                key: 'prio',
                header: 'Priorita',
                render: (e) => (
                  <Badge tone={e.priority === 'urgent' ? 'danger' : e.priority === 'today' ? 'warning' : 'neutral'}>
                    {formatPriority(e.priority)}
                  </Badge>
                ),
              },
            ]}
          />
        </div>
      )}

      {subTab === 'requests' && (
        <DataTable
          rows={requests}
          rowKey={(r) => r.id}
          emptyText="Žádné žádosti o výjezd z klientského portálu."
          columns={[
            {
              key: 'prio',
              header: 'Naléhavost',
              render: (r) => (
                <Badge
                  tone={
                    r.priority === 'urgent'
                      ? 'danger'
                      : r.priority === 'today'
                        ? 'warning'
                        : 'neutral'
                  }
                >
                  {formatPriority(r.priority)}
                </Badge>
              ),
            },
            {
              key: 'client',
              header: 'Klient & Důvod',
              render: (r) => (
                <div>
                  <div style={{ fontWeight: 600 }}>
                    {clientMap.get(r.clientId)?.displayName ?? r.clientId}
                  </div>
                  <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)', marginTop: 2 }}>
                    {applyCzechTypography(r.reason)}
                  </div>
                </div>
              ),
            },
            {
              key: 'date',
              header: 'Požadované datum',
              numeric: true,
              render: (r) => formatDateCz(r.preferredDate),
            },
            {
              key: 'status',
              header: 'Stav',
              render: (r) => (
                <Badge
                  tone={
                    r.status === 'approved'
                      ? 'success'
                      : r.status === 'rejected'
                        ? 'danger'
                        : 'warning'
                  }
                >
                  {formatRequestStatus(r.status)}
                </Badge>
              ),
            },
            {
              key: 'actions',
              header: 'Rozhodnutí',
              render: (r) =>
                r.status === 'pending' ? (
                  <div style={{ display: 'flex', gap: 8 }}>
                    <Button size="sm" onClick={() => handleDecision(r.id, 'approved')}>
                      Potvrdit
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => handleDecision(r.id, 'rejected')}
                    >
                      Odmítnout
                    </Button>
                  </div>
                ) : (
                  <span style={{ color: 'var(--vet-text-muted)' }}>Vyřízeno</span>
                ),
            },
          ]}
        />
      )}

      {subTab === 'route' && (
        <Card
          title="Optimalizace trasy výjezdů"
          subtitle="Výpočet pořadí zastávek (OSRM) včetně dělení výjezdného ve společné stáji."
          action={
            <Button onClick={handleOptimizeRoute}>
              <Navigation size={15} /> Spočítat optimální trasu dne
            </Button>
          }
        >
          {route ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <Badge tone="info">
                  Zdroj výpočtu:{' '}
                  {route.source === 'osrm-live'
                    ? 'OSRM silniční síť'
                    : 'Vzdušná vzdálenost (offline odhad)'}
                </Badge>
                <Badge tone="success">
                  Celkem: {route.totalKm} km · {route.totalMinutes} min jízdy
                </Badge>
              </div>
              <DataTable
                rows={route.stops}
                rowKey={(s) => s.id}
                columns={[
                  { key: 'ord', header: 'Pořadí', numeric: true, render: (s) => <strong>{s.order}.</strong> },
                  { key: 'lbl', header: 'Zastávka', render: (s) => s.label },
                  { key: 'km', header: 'Úsek (km)', numeric: true, render: (s) => `${s.distanceKmFromPrev} km` },
                  { key: 'min', header: 'Doba jízdy', numeric: true, render: (s) => `${s.travelMinutesFromPrev} min` },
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
            <div style={{ color: 'var(--vet-text-muted)', padding: '20px 0' }}>
              Kliknutím na tlačítko vpravo spočítáte optimální pořadí dnešních zastávek z výchozí základny v Benešově.
            </div>
          )}
        </Card>
      )}

      {subTab === 'unavailable' && (
        <DataTable
          rows={unavailable}
          rowKey={(u) => u.id}
          emptyText="Zatím nemáte naplánované žádné blokace volna či školení."
          columns={[
            { key: 'from', header: 'Od data', numeric: true, render: (u) => formatDateCz(u.startDate) },
            { key: 'to', header: 'Do data', numeric: true, render: (u) => formatDateCz(u.endDate) },
            { key: 'reason', header: 'Důvod', render: (u) => u.reason },
          ]}
        />
      )}

      <SlideoutDrawer
        open={blockDrawerOpen}
        title="Blokovat volno"
        width={480}
        onClose={() => setBlockDrawerOpen(false)}
        footer={
          <>
            <Button type="button" variant="tertiary" onClick={() => setBlockDrawerOpen(false)}>
              Zrušit
            </Button>
            <Button type="submit" form="m02-block-form" disabled={!blockStart}>
              Uložit
            </Button>
          </>
        }
      >
        <form
          id="m02-block-form"
          onSubmit={handleAddUnavailable}
          style={{ display: 'flex', flexDirection: 'column', gap: 20 }}
        >
          <Field label="Od" required>
            <DatePicker
              value={blockStart}
              onChange={setBlockStart}
              required
              placeholder="Vyberte datum…"
            />
          </Field>
          <Field label="Do">
            <DatePicker
              value={blockEnd}
              onChange={setBlockEnd}
              placeholder="Vyberte datum…"
            />
          </Field>
          <Field label="Důvod">
            <AutocompleteInput
              listKey="m02-block-reasons"
              value={blockReason}
              onChange={setBlockReason}
              options={[
                { value: 'Dovolená' },
                { value: 'Kongres KVL' },
                { value: 'Školení / seminář' },
                { value: 'Státní svátek' },
                { value: 'Servis vozu' },
                { value: 'Osobní volno' },
              ]}
              placeholder="Vyberte nebo napište důvod…"
            />
          </Field>
        </form>
      </SlideoutDrawer>
    </div>
  );
};
