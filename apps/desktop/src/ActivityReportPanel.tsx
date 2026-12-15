import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, Clock, Monitor, RefreshCw, Smartphone, Users } from 'lucide-react';
import type { User } from '@vet360/shared-domain';
import { Badge, Button, DataTable, Select, StatCard, type createApiClient } from '@vet360/ui';

interface PerUserStat {
  userId: string;
  fullName: string;
  email: string;
  role: string;
  isActive: boolean;
  sessionsCount: number;
  totalActiveSeconds: number;
  lastSeenAt: string | null;
  lastSection: string | null;
  isOnlineNow: boolean;
  surfaces: string[];
  topSections: string[];
}

interface ActivitySessionRow {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  appSurface: string;
  startedAt: string;
  lastSeenAt: string;
  activeSeconds: number;
  lastSection: string | null;
  sections: Record<string, number>;
  actionsCount: number;
  isOnlineNow: boolean;
}

interface TimelineRow {
  id: string;
  source: 'activity' | 'audit';
  userId: string;
  userName: string;
  appSurface: string;
  kind: string;
  summary: string;
  createdAt: string;
}

interface ActivityReportResponse {
  days: number;
  summary: {
    totalSessions: number;
    totalActiveSeconds: number;
    activeUsersCount: number;
    onlineNowCount: number;
  };
  perUser: PerUserStat[];
  sessions: ActivitySessionRow[];
  timeline: TimelineRow[];
}

const SURFACE_LABELS: Record<string, string> = {
  desktop: 'Počítač',
  mobile: 'Mobil',
  tablet: 'Tablet',
  portal: 'Portál',
  system: 'Systém',
};

const AUDIT_LABELS: Record<string, string> = {
  LOGIN: 'Přihlášení',
  LOGOUT: 'Odhlášení',
  UPDATE_PROFILE: 'Úprava profilu',
  UPDATE_SETTINGS: 'Úprava nastavení',
  UPDATE_SMTP: 'Nastavení SMTP',
  SET_GEMINI_KEY: 'Nastavení AI klíče',
  REMOVE_GEMINI_KEY: 'Odebrání AI klíče',
  ADMIN_RESET_PASSWORD: 'Reset hesla uživatele',
  CHANGE_PASSWORD: 'Změna hesla',
  CREATE_USER: 'Nový uživatel',
  CREATE_LOCATION: 'Nová provozovna',
  UPDATE_CLIENT: 'Úprava klienta',
  UPDATE_PATIENT: 'Úprava pacienta',
  SEND_EMAIL: 'Odeslání dokladu e-mailem',
  CSV_IMPORT: 'Import CSV',
};

function formatDurationCz(totalSeconds: number): string {
  const sec = Math.max(0, Math.round(totalSeconds));
  if (sec === 0) return '0 min';
  if (sec < 60) return `${sec} s`;
  const mins = Math.floor(sec / 60);
  if (mins < 60) return `${mins} min`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hours} h ${remMins} min` : `${hours} h`;
}

function formatDateTimeCz(iso: string | null): string {
  if (!iso) return 'Zatím bez aktivity';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('cs-CZ', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const ActivityReportPanel: React.FC<{
  api: ReturnType<typeof createApiClient>;
  users: User[];
}> = ({ api, users }) => {
  const [days, setDays] = useState<number>(30);
  const [userId, setUserId] = useState<string>('');
  const [search, setSearch] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ActivityReportResponse | null>(null);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ days: String(days) });
      if (userId) qs.set('userId', userId);
      const res = await api.get<ActivityReportResponse>(`/api/v1/admin/activity-report?${qs.toString()}`);
      setReport(res);
    } catch (err: any) {
      setError(err?.message ?? 'Nepodařilo se načíst přehled aktivity.');
    } finally {
      setLoading(false);
    }
  }, [api, days, userId]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const filteredTimeline = useMemo(() => {
    const list = report?.timeline ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (t) =>
        t.userName.toLowerCase().includes(q) ||
        t.summary.toLowerCase().includes(q) ||
        t.kind.toLowerCase().includes(q) ||
        (AUDIT_LABELS[t.kind] ?? '').toLowerCase().includes(q)
    );
  }, [report?.timeline, search]);

  return (
    <div style={{ marginTop: 24, display: 'flex', flexDirection: 'column', gap: 22 }}>
      {/* Filter bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
            {[
              { d: 1, label: 'Dnes (24 h)' },
              { d: 7, label: '7 dní' },
              { d: 30, label: '30 dní' },
              { d: 90, label: '90 dní' },
            ].map((opt) => (
              <Button
                key={opt.d}
                size="sm"
                variant={days === opt.d ? 'primary' : 'secondary'}
                onClick={() => setDays(opt.d)}
              >
                {opt.label}
              </Button>
            ))}
          </div>

          <div style={{ minWidth: 210 }}>
            <Select
              aria-label="Filtrovat uživatele"
              value={userId}
              onChange={(e) => setUserId(e.target.value)}
            >
              <option value="">Všichni uživatelé ({users.length})</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.fullName}
                </option>
              ))}
            </Select>
          </div>
        </div>

        <Button size="sm" variant="secondary" disabled={loading} onClick={() => void loadReport()}>
          <RefreshCw size={14} /> {loading ? 'Načítám…' : 'Obnovit'}
        </Button>
      </div>

      {error && (
        <div
          className="vet-badge vet-badge-danger"
          style={{ borderRadius: 12, padding: '10px 14px', whiteSpace: 'normal' }}
        >
          {error}
        </div>
      )}

      {/* KPI summary */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
          gap: 14,
        }}
      >
        <StatCard
          label="Právě online"
          value={report?.summary.onlineNowCount ?? 0}
          hint="Aktivní v posledních 3 min"
          icon={<Activity size={17} />}
        />
        <StatCard
          label="Aktivních uživatelů"
          value={`${report?.summary.activeUsersCount ?? 0} / ${report?.perUser.length ?? users.length}`}
          hint={`Za posledních ${days} dní`}
          icon={<Users size={17} />}
        />
        <StatCard
          label="Celkový aktivní čas"
          value={formatDurationCz(report?.summary.totalActiveSeconds ?? 0)}
          hint="Počítá se jen aktivní okno"
          icon={<Clock size={17} />}
        />
        <StatCard
          label="Počet pracovních relací"
          value={report?.summary.totalSessions ?? 0}
          hint="Počítač, mobil i tablet"
          icon={<Monitor size={17} />}
        />
      </div>

      {/* Per-user overview */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>Přehled podle uživatelů</h2>
        <DataTable
          rows={report?.perUser ?? []}
          rowKey={(u) => u.userId}
          emptyText="Zatím žádní uživatelé."
          columns={[
            {
              key: 'user',
              header: 'Uživatel',
              sortValue: (u) => u.fullName,
              render: (u) => (
                <div>
                  <strong>{u.fullName}</strong>
                  <div style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>{u.email}</div>
                </div>
              ),
            },
            {
              key: 'status',
              header: 'Stav / naposledy',
              sortValue: (u) => u.lastSeenAt ?? '',
              render: (u) =>
                u.isOnlineNow ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                    <Badge tone="success">● Online teď</Badge>
                    {u.lastSection && (
                      <span style={{ fontSize: 12, color: 'var(--vet-text-muted)' }}>
                        Sekce: {u.lastSection}
                      </span>
                    )}
                  </div>
                ) : u.lastSeenAt ? (
                  <div>
                    <div>{formatDateTimeCz(u.lastSeenAt)}</div>
                    {u.lastSection && (
                      <div style={{ fontSize: 12, color: 'var(--vet-text-muted)' }}>
                        Poslední: {u.lastSection}
                      </div>
                    )}
                  </div>
                ) : (
                  <Badge tone="neutral">Zatím se nepřihlásil</Badge>
                ),
            },
            {
              key: 'surfaces',
              header: 'Zařízení',
              render: (u) =>
                u.surfaces.length > 0 ? (
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                    {u.surfaces.map((sf) => (
                      <Badge key={sf} tone="info">
                        {sf === 'mobile' ? <Smartphone size={12} /> : <Monitor size={12} />}{' '}
                        {SURFACE_LABELS[sf] ?? sf}
                      </Badge>
                    ))}
                  </div>
                ) : (
                  <span style={{ color: 'var(--vet-text-subtle)' }}>—</span>
                ),
            },
            {
              key: 'sessions',
              header: 'Relací',
              numeric: true,
              sortValue: (u) => u.sessionsCount,
              render: (u) => <strong>{u.sessionsCount}</strong>,
            },
            {
              key: 'time',
              header: 'Aktivní čas',
              numeric: true,
              sortValue: (u) => u.totalActiveSeconds,
              render: (u) => <strong>{formatDurationCz(u.totalActiveSeconds)}</strong>,
            },
            {
              key: 'sections',
              header: 'Co dělal (nejčastější sekce)',
              render: (u) =>
                u.topSections.length > 0 ? (
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                    {u.topSections.map((sec) => (
                      <Badge key={sec} tone="neutral">
                        {sec}
                      </Badge>
                    ))}
                  </div>
                ) : (
                  <span style={{ color: 'var(--vet-text-subtle)' }}>—</span>
                ),
            },
          ]}
        />
      </div>

      {/* Individual sessions */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>
          Jednotlivé pracovní relace ({report?.sessions.length ?? 0})
        </h2>
        <DataTable
          rows={report?.sessions ?? []}
          rowKey={(s) => s.id}
          paginated
          defaultPageSize={10}
          emptyText="Za zvolené období zatím nebyly zaznamenány žádné relace."
          columns={[
            {
              key: 'who',
              header: 'Kdo',
              render: (s) => (
                <div>
                  <strong>{s.userName}</strong>
                  <div style={{ fontSize: 12, color: 'var(--vet-text-muted)' }}>
                    {SURFACE_LABELS[s.appSurface] ?? s.appSurface}
                  </div>
                </div>
              ),
            },
            {
              key: 'started',
              header: 'Začátek',
              sortValue: (s) => s.startedAt,
              render: (s) => formatDateTimeCz(s.startedAt),
            },
            {
              key: 'last',
              header: 'Poslední aktivita',
              sortValue: (s) => s.lastSeenAt,
              render: (s) =>
                s.isOnlineNow ? (
                  <Badge tone="success">● Online teď</Badge>
                ) : (
                  formatDateTimeCz(s.lastSeenAt)
                ),
            },
            {
              key: 'duration',
              header: 'Jak dlouho',
              numeric: true,
              sortValue: (s) => s.activeSeconds,
              render: (s) => <strong>{formatDurationCz(s.activeSeconds)}</strong>,
            },
            {
              key: 'what',
              header: 'Navštívené sekce',
              render: (s) => {
                const entries = Object.entries(s.sections ?? {});
                if (entries.length === 0) return s.lastSection ?? '—';
                return (
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                    {entries.slice(0, 5).map(([sec, secTime]) => (
                      <Badge key={sec} tone="neutral">
                        {sec}
                        {secTime >= 60 ? ` (${formatDurationCz(secTime)})` : ''}
                      </Badge>
                    ))}
                  </div>
                );
              },
            },
          ]}
        />
      </div>

      {/* Detailed chronological timeline */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>
          Podrobná časová osa — co přesně v systému dělal
        </h2>
        <DataTable
          rows={filteredTimeline}
          rowKey={(t) => t.id}
          searchValue={search}
          onSearchChange={setSearch}
          searchPlaceholder="Hledat uživatele, sekci nebo akci…"
          paginated
          defaultPageSize={15}
          emptyText="Zatím žádné zaznamenané akce."
          columns={[
            {
              key: 'when',
              header: 'Kdy',
              sortValue: (t) => t.createdAt,
              render: (t) => formatDateTimeCz(t.createdAt),
            },
            {
              key: 'who',
              header: 'Kdo',
              render: (t) => <strong>{t.userName}</strong>,
            },
            {
              key: 'kind',
              header: 'Sekce / Akce',
              render: (t) => (
                <Badge tone={t.source === 'audit' ? 'info' : 'neutral'}>
                  {AUDIT_LABELS[t.kind] ?? t.kind}
                </Badge>
              ),
            },
            {
              key: 'detail',
              header: 'Detail',
              render: (t) => t.summary,
            },
          ]}
        />
      </div>
    </div>
  );
};
