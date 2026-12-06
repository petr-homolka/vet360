import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarOff,
  Car,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  ListTodo,
  Lock,
  MapPin,
  Navigation,
  PawPrint,
  Plus,
  RefreshCw,
  Stethoscope,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  applyCzechTypography,
  CATEGORY_SHORT_LABELS,
  type CalendarEvent,
  type CalendarEventKind,
  type CalendarLayer,
  type Client,
  type GoogleCalendarSyncConfig,
  type Patient,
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
  Input,
  PageHeader,
  Select,
  SlideoutDrawer,
  Switch,
  Textarea,
  UnderlineTabs,
  type createApiClient,
} from '@vet360/ui';
import type {
  RouteOptimizationResult,
  UnavailableDate,
  VisitRequest,
} from './types.js';

type CalendarViewMode = 'day' | 'week' | 'month' | 'agenda';

interface LayerStyleMeta {
  label: string;
  color: string;
  bg: string;
  border: string;
}

const LAYER_META: Record<CalendarLayer, LayerStyleMeta> = {
  vet_work: {
    label: 'Pracovní výjezdy',
    color: '#4b40c9',
    bg: '#efeefc',
    border: '#6358de',
  },
  personal: {
    label: 'Soukromé události',
    color: '#b45309',
    bg: '#fef3c7',
    border: '#d97706',
  },
  tasks: {
    label: 'Úkoly a připomínky',
    color: '#02835c',
    bg: '#effaf7',
    border: '#0b996f',
  },
  team: {
    label: 'Tým a kolegové',
    color: '#1d4ed8',
    bg: '#eff6ff',
    border: '#3b82f6',
  },
  patient_timeline: {
    label: 'Zvířata a lhůty',
    color: '#0f766e',
    bg: '#e8fedf',
    border: '#0b996f',
  },
  client_portal: {
    label: 'Klientský portál',
    color: '#6d28d9',
    bg: '#f5f3ff',
    border: '#8b5cf6',
  },
  inventory_expiry: {
    label: 'Sklad a expirace',
    color: '#c2410c',
    bg: '#fff4f0',
    border: '#ea580c',
  },
  legislation: {
    label: 'Legislativa a STK',
    color: '#b51d37',
    bg: '#ffecee',
    border: '#cf1a3b',
  },
  mailorder: {
    label: 'Opakované zásilky',
    color: '#0d9488',
    bg: '#f0fdfa',
    border: '#14b8a6',
  },
  hospitalization: {
    label: 'Hospitalizace',
    color: '#475569',
    bg: '#f1f5f9',
    border: '#64748b',
  },
};

const QUICK_CZ_PRESETS = [
  { label: 'Benešov – centrum', lat: 49.7815, lng: 14.6869 },
  { label: 'Vlašim', lat: 49.7066, lng: 14.8986 },
  { label: 'Říčany', lat: 49.9917, lng: 14.6542 },
  { label: 'Sedlčany', lat: 49.6606, lng: 14.4264 },
  { label: 'Praha – Chodov', lat: 50.0315, lng: 14.4922 },
  { label: 'Tábor', lat: 49.4144, lng: 14.6578 },
];

const HOURS = Array.from({ length: 14 }, (_, i) => i + 7); // 07:00 .. 20:00
const HOUR_HEIGHT = 76;
const DOW_SHORT = ['Po', 'Út', 'St', 'Čt', 'Pá', 'So', 'Ne'];
const MONTHS_CZ = [
  'Leden',
  'Únor',
  'Březen',
  'Duben',
  'Květen',
  'Červen',
  'Červenec',
  'Srpen',
  'Září',
  'Říjen',
  'Listopad',
  'Prosinec',
];

function toYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseYmd(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function addDays(ymd: string, delta: number): string {
  const d = parseYmd(ymd);
  d.setDate(d.getDate() + delta);
  return toYmd(d);
}

function getMondayOfWeek(ymd: string): string {
  const d = parseYmd(ymd);
  const dow = (d.getDay() + 6) % 7; // Monday = 0
  d.setDate(d.getDate() - dow);
  return toYmd(d);
}

function getMonthCells(year: number, monthIdx: number): Array<{ ymd: string; inMonth: boolean }> {
  const first = new Date(year, monthIdx, 1);
  const offset = (first.getDay() + 6) % 7;
  const start = new Date(year, monthIdx, 1 - offset);
  const cells: Array<{ ymd: string; inMonth: boolean }> = [];
  for (let i = 0; i < 42; i++) {
    const cur = new Date(start);
    cur.setDate(start.getDate() + i);
    cells.push({
      ymd: toYmd(cur),
      inMonth: cur.getMonth() === monthIdx,
    });
  }
  return cells;
}

function getHourMinutes(iso: string): number {
  const hh = Number(iso.slice(11, 13)) || 9;
  const mm = Number(iso.slice(14, 16)) || 0;
  return hh * 60 + mm;
}

function formatNorm(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export const CalendarRoutesWorkspace: React.FC<{
  api: ReturnType<typeof createApiClient>;
  clients: Client[];
  patients?: Patient[];
  calendar: CalendarEvent[];
  onRefreshCore: () => Promise<void>;
  onOpenPatient?: (patient: Patient) => void;
}> = ({ api, clients, patients = [], calendar, onRefreshCore, onOpenPatient }) => {
  const todayYmd = useMemo(() => toYmd(new Date()), []);
  const [requests, setRequests] = useState<VisitRequest[]>([]);
  const [unavailable, setUnavailable] = useState<UnavailableDate[]>([]);
  const [route, setRoute] = useState<RouteOptimizationResult | null>(null);
  const [syncConfig, setSyncConfig] = useState<GoogleCalendarSyncConfig | null>(null);
  const [feedBasePath, setFeedBasePath] = useState<string>('');

  const [subTab, setSubTab] = useState<'calendar' | 'requests' | 'route' | 'google' | 'unavailable'>(
    'calendar'
  );
  const [viewMode, setViewMode] = useState<CalendarViewMode>('week');
  const [focusDate, setFocusDate] = useState<string>(todayYmd);
  const [miniMonthDate, setMiniMonthDate] = useState<{ year: number; month: number }>(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });

  const [selectedPatientFilterId, setSelectedPatientFilterId] = useState<string>('');
  const [activeLayers, setActiveLayers] = useState<Record<CalendarLayer, boolean>>({
    vet_work: true,
    personal: true,
    tasks: true,
    team: true,
    patient_timeline: true,
    client_portal: true,
    inventory_expiry: true,
    legislation: true,
    mailorder: true,
    hospitalization: false,
  });

  // Event drawer state (Create or Edit)
  const [eventDrawerOpen, setEventDrawerOpen] = useState(false);
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [evKind, setEvKind] = useState<CalendarEventKind>('field_visit');
  const [evLayer, setEvLayer] = useState<CalendarLayer>('vet_work');
  const [evTitle, setEvTitle] = useState('');
  const [evDate, setEvDate] = useState(todayYmd);
  const [evStartTime, setEvStartTime] = useState('09:00');
  const [evEndTime, setEvEndTime] = useState('10:00');
  const [evAllDay, setEvAllDay] = useState(false);
  const [evClientId, setEvClientId] = useState('');
  const [evPatientId, setEvPatientId] = useState('');
  const [evPriority, setEvPriority] = useState<'normal' | 'today' | 'urgent'>('normal');
  const [evTravelMin, setEvTravelMin] = useState('15');
  const [evIncludeInRoute, setEvIncludeInRoute] = useState(false);
  const [evAddress, setEvAddress] = useState('');
  const [evGpsLat, setEvGpsLat] = useState('');
  const [evGpsLng, setEvGpsLng] = useState('');
  const [evDescription, setEvDescription] = useState('');
  const [evCompleted, setEvCompleted] = useState(false);

  // Unavailable drawer state
  const [blockDrawerOpen, setBlockDrawerOpen] = useState(false);
  const [blockStart, setBlockStart] = useState('');
  const [blockEnd, setBlockEnd] = useState('');
  const [blockReason, setBlockReason] = useState('');

  // Route optimization options
  const [routeIncludePrivate, setRouteIncludePrivate] = useState(true);
  const [routeDateFilter, setRouteDateFilter] = useState<string>('');

  // Google Calendar & ICS import state
  const [icsImportText, setIcsImportText] = useState('');
  const [icsImportLayer, setIcsImportLayer] = useState<CalendarLayer>('personal');
  const [copiedFeedKey, setCopiedFeedKey] = useState<string | null>(null);
  const [syncPatientSelectId, setSyncPatientSelectId] = useState('');

  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const [reqRes, unRes, syncRes] = await Promise.all([
      api.get<{ requests: VisitRequest[] }>('/api/v1/m02/visit-requests'),
      api.get<{ unavailable: UnavailableDate[] }>('/api/v1/m02/unavailable'),
      api
        .get<{ config: GoogleCalendarSyncConfig; feedBasePath: string }>('/api/v1/m02/google-sync')
        .catch(() => null),
    ]);
    setRequests(reqRes.requests);
    setUnavailable(unRes.unavailable);
    if (syncRes) {
      setSyncConfig(syncRes.config);
      setFeedBasePath(syncRes.feedBasePath);
    }
  }, [api]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const clientMap = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients]);
  const patientMap = useMemo(() => new Map(patients.map((p) => [p.id, p])), [patients]);

  const resolveEventPatients = useCallback(
    (ev: CalendarEvent): Patient[] => {
      const matched: Patient[] = [];
      const seen = new Set<string>();
      if (ev.patientId) {
        const direct = patientMap.get(ev.patientId);
        if (direct) {
          matched.push(direct);
          seen.add(direct.id);
        }
      }
      const isAnimalLayer =
        ev.layer === 'vet_work' || ev.layer === 'client_portal' || ev.layer === 'patient_timeline';
      if (ev.clientId || isAnimalLayer) {
        const titleNorm = formatNorm(ev.title);
        const candidates = ev.clientId
          ? patients.filter((p) => p.clientId === ev.clientId)
          : patients;
        for (const p of candidates) {
          if (seen.has(p.id)) continue;
          const nameNorm = formatNorm(p.name).trim();
          if (nameNorm.length < 2) continue;
          const escaped = nameNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const re = new RegExp(`(^|[^a-z0-9])${escaped}($|[^a-z0-9])`);
          if (re.test(titleNorm)) {
            matched.push(p);
            seen.add(p.id);
          }
        }
      }
      return matched;
    },
    [patientMap, patients]
  );

  const filteredEvents = useMemo(() => {
    return calendar.filter((ev) => {
      if (!activeLayers[ev.layer]) return false;
      if (selectedPatientFilterId) {
        const matched = resolveEventPatients(ev);
        if (!matched.some((p) => p.id === selectedPatientFilterId)) return false;
      }
      return true;
    });
  }, [calendar, activeLayers, selectedPatientFilterId, resolveEventPatients]);

  const eventsByDay = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const ev of filteredEvents) {
      const ymd = ev.startAt.slice(0, 10);
      const list = map.get(ymd) ?? [];
      list.push(ev);
      map.set(ymd, list);
    }
    return map;
  }, [filteredEvents]);

  const layerCounts = useMemo(() => {
    const counts: Partial<Record<CalendarLayer, number>> = {};
    for (const ev of calendar) {
      counts[ev.layer] = (counts[ev.layer] ?? 0) + 1;
    }
    return counts;
  }, [calendar]);

  const openCreateDrawer = (prefill?: {
    date?: string;
    startTime?: string;
    kind?: CalendarEventKind;
  }) => {
    const kind = prefill?.kind ?? 'field_visit';
    setEditingEventId(null);
    setEvKind(kind);
    setEvLayer(kind === 'private' ? 'personal' : kind === 'task' ? 'tasks' : 'vet_work');
    setEvTitle('');
    setEvDate(prefill?.date ?? focusDate);
    const st = prefill?.startTime ?? '09:00';
    setEvStartTime(st);
    const startHr = Math.min(22, (Number(st.slice(0, 2)) || 9) + 1);
    setEvEndTime(`${String(startHr).padStart(2, '0')}:${st.slice(3, 5) || '00'}`);
    setEvAllDay(false);
    setEvClientId('');
    setEvPatientId(selectedPatientFilterId || '');
    setEvPriority('normal');
    setEvTravelMin(kind === 'field_visit' ? '20' : '');
    setEvIncludeInRoute(kind === 'private');
    setEvAddress('');
    setEvGpsLat('');
    setEvGpsLng('');
    setEvDescription('');
    setEvCompleted(false);
    setErrorMsg(null);
    setEventDrawerOpen(true);
  };

  const openEditDrawer = (ev: CalendarEvent) => {
    setEditingEventId(ev.id);
    const kind: CalendarEventKind =
      ev.eventKind ??
      (ev.layer === 'personal' || ev.isPrivate
        ? 'private'
        : ev.layer === 'tasks'
          ? 'task'
          : ev.status === 'alert'
            ? 'alert'
            : 'field_visit');
    setEvKind(kind);
    setEvLayer(ev.layer);
    setEvTitle(ev.title);
    setEvDate(ev.startAt.slice(0, 10));
    setEvStartTime(ev.startAt.slice(11, 16) || '09:00');
    setEvEndTime(ev.endAt.slice(11, 16) || '10:00');
    setEvAllDay(ev.allDay);
    setEvClientId(ev.clientId ?? '');
    setEvPatientId(ev.patientId ?? '');
    setEvPriority(ev.priority ?? 'normal');
    setEvTravelMin(ev.travelMinutesBefore !== undefined ? String(ev.travelMinutesBefore) : '');
    setEvIncludeInRoute(Boolean(ev.includeInRoute));
    setEvAddress(ev.address ?? '');
    setEvGpsLat(ev.gpsLat !== undefined ? String(ev.gpsLat) : '');
    setEvGpsLng(ev.gpsLng !== undefined ? String(ev.gpsLng) : '');
    setEvDescription(ev.description ?? '');
    setEvCompleted(Boolean(ev.isCompleted));
    setErrorMsg(null);
    setEventDrawerOpen(true);
  };

  const handleSaveEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!evTitle.trim()) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const startAt = `${evDate}T${evAllDay ? '08:00' : evStartTime}:00.000Z`;
      const endAt = `${evDate}T${evAllDay ? '18:00' : evEndTime}:00.000Z`;
      const payload = {
        layer: evLayer,
        eventKind: evKind,
        title: evTitle.trim(),
        description: evDescription.trim() || undefined,
        startAt,
        endAt,
        allDay: evAllDay,
        clientId: evClientId || undefined,
        patientId: evPatientId || undefined,
        priority: evPriority,
        travelMinutesBefore: evTravelMin ? Number(evTravelMin) : undefined,
        includeInRoute: evIncludeInRoute,
        address: evAddress.trim() || undefined,
        gpsLat: evGpsLat.trim() ? Number(evGpsLat) : undefined,
        gpsLng: evGpsLng.trim() ? Number(evGpsLng) : undefined,
        isPrivate: evKind === 'private' || evLayer === 'personal',
        isCompleted: evCompleted,
      };
      if (editingEventId) {
        await api.patch(`/api/v1/calendar/${editingEventId}`, payload);
        setNotice('Událost kalendáře byla aktualizována.');
      } else {
        await api.post('/api/v1/calendar', payload);
        setNotice(
          evKind === 'private' && evIncludeInRoute
            ? 'Soukromá událost byla uložena a započítána pro výpočet tras.'
            : 'Událost byla přidána do kalendáře.'
        );
      }
      setEventDrawerOpen(false);
      await onRefreshCore();
    } catch (err: any) {
      setErrorMsg(err?.message ?? 'Uložení události selhalo.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteEvent = async () => {
    if (!editingEventId) return;
    setSaving(true);
    try {
      await api.del(`/api/v1/calendar/${editingEventId}`);
      setEventDrawerOpen(false);
      setNotice('Událost byla odstraněna z kalendáře.');
      await onRefreshCore();
    } catch (err: any) {
      setErrorMsg(err?.message ?? 'Smazání události selhalo.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleCompleted = async (ev: CalendarEvent, stopEvent?: React.MouseEvent) => {
    stopEvent?.stopPropagation();
    await api.patch(`/api/v1/calendar/${ev.id}`, { isCompleted: !ev.isCompleted });
    await onRefreshCore();
  };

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
    const res = await api.post<RouteOptimizationResult>('/api/v1/m02/optimize-route', {
      includePrivate: routeIncludePrivate,
      date: routeDateFilter || undefined,
    });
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

  const handleDownloadIcs = async (patientId?: string) => {
    const query = patientId ? `?patientId=${encodeURIComponent(patientId)}` : '';
    const res = await api.get<{ ics: string }>(`/api/v1/m02/calendar.ics${query}`);
    const blob = new Blob([res.ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const pat = patientId ? patientMap.get(patientId) : undefined;
    a.download = pat ? `vet360-${formatNorm(pat.name).replace(/\s+/g, '-')}.ics` : 'vet360-kalendar.ics';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportIcs = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!icsImportText.trim()) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await api.post<{ importedCount: number; skippedCount: number }>(
        '/api/v1/m02/ics/import',
        {
          ics: icsImportText,
          targetLayer: icsImportLayer,
          isPrivate: icsImportLayer === 'personal',
        }
      );
      setIcsImportText('');
      setNotice(
        `Import .ics dokončen: ${res.importedCount} nových událostí přidáno, ${res.skippedCount} duplicit přeskočeno.`
      );
      await onRefreshCore();
    } catch (err: any) {
      setErrorMsg(err?.message ?? 'Import .ics selhal.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveGoogleSync = async () => {
    if (!syncConfig) return;
    setSaving(true);
    try {
      const res = await api.patch<{ config: GoogleCalendarSyncConfig; feedBasePath: string }>(
        '/api/v1/m02/google-sync',
        syncConfig
      );
      setSyncConfig(res.config);
      setFeedBasePath(res.feedBasePath);
      setNotice('Konfigurace synchronizace s Google Kalendářem byla uložena.');
    } finally {
      setSaving(false);
    }
  };

  const navigateRange = (dir: -1 | 1) => {
    if (viewMode === 'day') {
      setFocusDate((prev) => addDays(prev, dir));
    } else if (viewMode === 'week') {
      setFocusDate((prev) => addDays(prev, dir * 7));
    } else {
      const d = parseYmd(focusDate);
      d.setMonth(d.getMonth() + dir);
      setFocusDate(toYmd(d));
    }
  };

  const weekDays = useMemo(() => {
    const mon = getMondayOfWeek(focusDate);
    return Array.from({ length: 7 }, (_, i) => addDays(mon, i));
  }, [focusDate]);

  const monthCells = useMemo(() => {
    const d = parseYmd(focusDate);
    return getMonthCells(d.getFullYear(), d.getMonth());
  }, [focusDate]);

  const miniCells = useMemo(
    () => getMonthCells(miniMonthDate.year, miniMonthDate.month),
    [miniMonthDate]
  );

  const rangeHeading = useMemo(() => {
    if (viewMode === 'day') {
      return formatDateCz(focusDate);
    }
    if (viewMode === 'week') {
      const first = weekDays[0];
      const last = weekDays[6];
      return `${formatDateCz(first)} – ${formatDateCz(last)}`;
    }
    const d = parseYmd(focusDate);
    return `${MONTHS_CZ[d.getMonth()]} ${d.getFullYear()}`;
  }, [viewMode, focusDate, weekDays]);

  const pendingReqCount = requests.filter((r) => r.status === 'pending').length;
  const selectedFilterPatient = selectedPatientFilterId
    ? patientMap.get(selectedPatientFilterId)
    : undefined;

  const apiOrigin =
    typeof window !== 'undefined'
      ? (import.meta as any).env?.VITE_API_URL ?? `${window.location.protocol}//${window.location.hostname}:3001`
      : 'http://localhost:3001';

  const copyFeedUrl = async (key: string, url: string) => {
    await navigator.clipboard?.writeText(url);
    setCopiedFeedKey(key);
    setTimeout(() => setCopiedFeedKey((prev) => (prev === key ? null : prev)), 2500);
  };

  const renderEventKindBadge = (ev: CalendarEvent, compact = false) => {
    const kind =
      ev.eventKind ??
      (ev.layer === 'personal' || ev.isPrivate
        ? 'private'
        : ev.layer === 'tasks'
          ? 'task'
          : ev.status === 'alert'
            ? 'alert'
            : 'field_visit');

    if (kind === 'private') {
      return (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontWeight: 600, whiteSpace: 'nowrap' }}>
          <Lock size={11} /> {compact ? 'Soukr.' : ev.includeInRoute ? 'Soukromé · Trasa' : 'Soukromé'}
        </span>
      );
    }
    if (kind === 'task') {
      return (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontWeight: 600, whiteSpace: 'nowrap' }}>
          <ListTodo size={11} /> Úkol
        </span>
      );
    }
    if (kind === 'clinic') {
      return (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontWeight: 600, whiteSpace: 'nowrap' }}>
          <Stethoscope size={11} /> Ordinace
        </span>
      );
    }
    return (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontWeight: 600, whiteSpace: 'nowrap' }}>
        <Car size={11} /> Výjezd
      </span>
    );
  };

  const renderTimeGrid = (days: string[]) => {
    const isWeek = days.length > 1;
    const gridTemplate = `54px repeat(${days.length}, minmax(${isWeek ? '114px' : '320px'}, 1fr))`;

    return (
      <div className="vet-gcal-timegrid-wrap">
        <div className="vet-gcal-head-row" style={{ gridTemplateColumns: gridTemplate }}>
          <div style={{ padding: 8, fontSize: 11, color: 'var(--vet-text-muted)', textAlign: 'right' }}>
            Čas
          </div>
          {days.map((ymd) => {
            const d = parseYmd(ymd);
            const dowIdx = (d.getDay() + 6) % 7;
            const isToday = ymd === todayYmd;
            return (
              <div key={ymd} className="vet-gcal-day-head">
                <div style={{ fontSize: 12, color: isToday ? '#6358de' : 'var(--vet-text-muted)', fontWeight: 600 }}>
                  {DOW_SHORT[dowIdx]}
                </div>
                <div className={`vet-gcal-day-num ${isToday ? 'vet-gcal-day-num-today' : ''}`}>
                  {d.getDate()}
                </div>
              </div>
            );
          })}
        </div>

        {/* All-day / alerts strip */}
        <div className="vet-gcal-allday-row" style={{ gridTemplateColumns: gridTemplate }}>
          <div style={{ padding: '8px 8px 4px 0', fontSize: 11, color: 'var(--vet-text-muted)', textAlign: 'right' }}>
            Celý den
          </div>
          {days.map((ymd) => {
            const allDayEvs = (eventsByDay.get(ymd) ?? []).filter((e) => e.allDay || e.status === 'alert');
            return (
              <div key={ymd} className="vet-gcal-allday-cell">
                {allDayEvs.map((ev) => {
                  const meta = LAYER_META[ev.layer] ?? LAYER_META.vet_work;
                  return (
                    <button
                      key={ev.id}
                      type="button"
                      className="vet-gcal-chip"
                      onClick={() => openEditDrawer(ev)}
                      style={{
                        background: meta.bg,
                        color: meta.color,
                        borderLeft: `3px solid ${meta.border}`,
                        fontWeight: 600,
                      }}
                      title={ev.title}
                    >
                      {ev.title}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>

        {/* Hourly grid */}
        <div className="vet-gcal-body-grid" style={{ gridTemplateColumns: gridTemplate }}>
          <div className="vet-gcal-gutter">
            {HOURS.map((hr) => (
              <div key={hr} className="vet-gcal-gutter-hour">
                {String(hr).padStart(2, '0')}:00
              </div>
            ))}
          </div>

          {days.map((ymd) => {
            const timedEvs = (eventsByDay.get(ymd) ?? [])
              .filter((e) => !e.allDay && e.status !== 'alert')
              .sort((a, b) => getHourMinutes(a.startAt) - getHourMinutes(b.startAt));
            return (
              <div key={ymd} className="vet-gcal-col">
                {HOURS.map((hr) => (
                  <div
                    key={hr}
                    className="vet-gcal-hour-slot"
                    title={`Přidat událost ${formatDateCz(ymd)} v ${String(hr).padStart(2, '0')}:00`}
                    onClick={() =>
                      openCreateDrawer({ date: ymd, startTime: `${String(hr).padStart(2, '0')}:00` })
                    }
                  />
                ))}

                {timedEvs.map((ev, idx) => {
                  const startMin = getHourMinutes(ev.startAt);
                  const endMin = Math.max(startMin + 30, getHourMinutes(ev.endAt));
                  const topPx = Math.max(0, ((startMin - 7 * 60) / 60) * HOUR_HEIGHT);
                  const heightPx = Math.max(54, ((endMin - startMin) / 60) * HOUR_HEIGHT);
                  const meta = LAYER_META[ev.layer] ?? LAYER_META.vet_work;
                  const matchedPatients = resolveEventPatients(ev);
                  const speciesText = Array.from(new Set(matchedPatients.map((p) => p.speciesName))).join(
                    ', '
                  );
                  const travelMin = ev.travelMinutesBefore ?? 0;
                  const prevEndMin =
                    idx > 0
                      ? Math.max(
                          getHourMinutes(timedEvs[idx - 1].startAt) + 30,
                          getHourMinutes(timedEvs[idx - 1].endAt)
                        )
                      : 0;
                  const freeGapMin = idx > 0 ? Math.max(0, startMin - prevEndMin) : 999;
                  const drawTravelAbove = travelMin > 0 && freeGapMin >= 15 && topPx >= 18;
                  const travelPx = drawTravelAbove
                    ? Math.min((freeGapMin / 60) * HOUR_HEIGHT - 2, Math.max(16, (travelMin / 60) * HOUR_HEIGHT))
                    : 0;

                  return (
                    <React.Fragment key={ev.id}>
                      {drawTravelAbove && travelPx > 12 && (
                        <div
                          className="vet-gcal-travel-strip"
                          style={{ top: topPx - travelPx, height: travelPx }}
                        >
                          +{travelMin} min přejezd
                        </div>
                      )}
                      <div
                        className="vet-gcal-event"
                        onClick={(e) => {
                          e.stopPropagation();
                          openEditDrawer(ev);
                        }}
                        style={{
                          top: topPx,
                          height: heightPx,
                          padding: isWeek ? '4px 6px' : '6px 10px',
                          background: meta.bg,
                          borderLeft: `4px solid ${meta.border}`,
                          color: '#1b1b1b',
                          opacity: ev.isCompleted ? 0.65 : 1,
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 4,
                            fontSize: 10.5,
                            color: meta.color,
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                          }}
                        >
                          {renderEventKindBadge(ev, isWeek)}
                          <span style={{ fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>
                            {ev.startAt.slice(11, 16)}
                            {!drawTravelAbove && travelMin > 0 ? ` (+${travelMin}m)` : ''}
                          </span>
                        </div>

                        <div
                          style={{
                            fontWeight: 600,
                            fontSize: isWeek ? 12 : 13.5,
                            textDecoration: ev.isCompleted ? 'line-through' : 'none',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 4,
                          }}
                          title={ev.title}
                        >
                          {(ev.layer === 'tasks' || ev.eventKind === 'task') && (
                            <input
                              type="checkbox"
                              checked={Boolean(ev.isCompleted)}
                              onChange={() => {}}
                              onClick={(e) => handleToggleCompleted(ev, e)}
                              aria-label="Splnit úkol"
                              style={{ width: 13, height: 13 }}
                            />
                          )}
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {applyCzechTypography(ev.title)}
                          </span>
                        </div>

                        {speciesText && (
                          <div
                            style={{
                              fontSize: 11,
                              color: '#374151',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 3,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                            title={speciesText}
                          >
                            <PawPrint size={10} style={{ flexShrink: 0 }} />
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {speciesText}
                            </span>
                          </div>
                        )}
                        {ev.address && !speciesText && (
                          <div
                            style={{
                              fontSize: 11,
                              color: 'var(--vet-text-muted)',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            <MapPin size={10} style={{ verticalAlign: 'middle' }} /> {ev.address}
                          </div>
                        )}
                      </div>
                    </React.Fragment>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div>
      <PageHeader
        title="Kalendáře & Trasy"
        subtitle="Interaktivní denní, týdenní i měsíční kalendář, zvířecí karty, soukromé zastávky v trasách a Google / .ics synchronizace."
        actions={
          <>
            <Button variant="secondary" onClick={() => handleDownloadIcs(selectedPatientFilterId || undefined)}>
              <Download size={16} /> Export .ics
            </Button>
            <Button variant="secondary" onClick={() => setBlockDrawerOpen(true)}>
              <CalendarOff size={16} /> Blokovat volno
            </Button>
            <Button onClick={() => openCreateDrawer()}>
              <Plus size={16} /> Nová událost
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

      {errorMsg && (
        <div
          style={{
            marginBottom: 20,
            padding: '12px 16px',
            borderRadius: 12,
            background: '#ffecee',
            color: '#b51d37',
            fontWeight: 500,
          }}
        >
          {errorMsg}
        </div>
      )}

      <UnderlineTabs
        activeId={subTab}
        onChange={(id) => setSubTab(id as any)}
        tabs={[
          { id: 'calendar', label: 'Kalendář', count: filteredEvents.length },
          { id: 'requests', label: 'Žádosti o výjezd', count: pendingReqCount || undefined },
          { id: 'route', label: 'Optimalizace trasy (OSRM)' },
          { id: 'google', label: 'Google Kalendář & Sync' },
          { id: 'unavailable', label: 'Nedostupnost', count: unavailable.length },
        ]}
      />

      {subTab === 'calendar' && (
        <div className="vet-gcal-shell">
          {/* Left Google Calendar Sidebar */}
          <aside className="vet-gcal-sidebar">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <Button onClick={() => openCreateDrawer({ kind: 'field_visit' })} style={{ width: '100%' }}>
                <Plus size={16} /> Nový výjezd / událost
              </Button>
              <Button
                variant="secondary"
                onClick={() => openCreateDrawer({ kind: 'private' })}
                style={{ width: '100%' }}
              >
                <Lock size={15} /> Soukromé se zastávkou
              </Button>
            </div>

            {/* Mini Month Calendar */}
            <div className="vet-gcal-mini">
              <div className="vet-gcal-mini-head">
                <span>
                  {MONTHS_CZ[miniMonthDate.month]} {miniMonthDate.year}
                </span>
                <div style={{ display: 'inline-flex', gap: 2 }}>
                  <button
                    type="button"
                    className="vet-tabs-scroll-btn"
                    onClick={() =>
                      setMiniMonthDate((p) =>
                        p.month === 0 ? { year: p.year - 1, month: 11 } : { year: p.year, month: p.month - 1 }
                      )
                    }
                    aria-label="Předchozí měsíc"
                  >
                    <ChevronLeft size={14} />
                  </button>
                  <button
                    type="button"
                    className="vet-tabs-scroll-btn"
                    onClick={() =>
                      setMiniMonthDate((p) =>
                        p.month === 11 ? { year: p.year + 1, month: 0 } : { year: p.year, month: p.month + 1 }
                      )
                    }
                    aria-label="Další měsíc"
                  >
                    <ChevronRight size={14} />
                  </button>
                </div>
              </div>

              <div className="vet-gcal-mini-grid">
                {DOW_SHORT.map((d) => (
                  <div key={d} className="vet-gcal-mini-dow">
                    {d}
                  </div>
                ))}
                {miniCells.map((cell) => {
                  const hasEv = (eventsByDay.get(cell.ymd)?.length ?? 0) > 0;
                  const isToday = cell.ymd === todayYmd;
                  const isSel = cell.ymd === focusDate;
                  return (
                    <button
                      key={cell.ymd}
                      type="button"
                      onClick={() => setFocusDate(cell.ymd)}
                      className={[
                        'vet-gcal-mini-day',
                        !cell.inMonth && 'vet-gcal-mini-day-muted',
                        isSel && !isToday && 'vet-gcal-mini-day-selected',
                        isToday && 'vet-gcal-mini-day-today',
                      ]
                        .filter(Boolean)
                        .join(' ')}
                    >
                      {Number(cell.ymd.slice(8, 10))}
                      {hasEv && !isToday && <span className="vet-gcal-mini-dot" />}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Per-animal dedicated calendar filter */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--vet-text)' }}>
                Kalendář konkrétního zvířete
              </div>
              <Select
                searchable
                clearable
                searchPlaceholder="Hledat zvíře nebo druh…"
                value={selectedPatientFilterId}
                onChange={(e) => setSelectedPatientFilterId(e.target.value)}
              >
                <option value="">Všechna zvířata</option>
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — {p.speciesName}
                  </option>
                ))}
              </Select>
              {selectedFilterPatient && (
                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: 10,
                    background: '#efeefc',
                    fontSize: 13,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div>
                    <strong>{selectedFilterPatient.name}</strong> ({selectedFilterPatient.speciesName})
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => handleDownloadIcs(selectedFilterPatient.id)}
                    >
                      <Download size={13} /> .ics zvířete
                    </Button>
                    {onOpenPatient && (
                      <Button
                        size="sm"
                        variant="tertiary"
                        onClick={() => onOpenPatient(selectedFilterPatient)}
                      >
                        <ExternalLink size={13} /> Karta
                      </Button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Multi-layer checkboxes */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--vet-text)', marginBottom: 4 }}>
                Vrstvy kalendáře
              </div>
              {(Object.keys(LAYER_META) as CalendarLayer[]).map((layer) => {
                const meta = LAYER_META[layer];
                const cnt = layerCounts[layer] ?? 0;
                return (
                  <label key={layer} className="vet-gcal-layer-row">
                    <input
                      type="checkbox"
                      checked={activeLayers[layer]}
                      onChange={() =>
                        setActiveLayers((prev) => ({ ...prev, [layer]: !prev[layer] }))
                      }
                      style={{ width: 16, height: 16 }}
                    />
                    <span className="vet-gcal-layer-dot" style={{ background: meta.border }} />
                    <span style={{ flex: 1, fontSize: 13.5 }}>{meta.label}</span>
                    {cnt > 0 && (
                      <span style={{ fontSize: 12, color: 'var(--vet-text-muted)' }}>{cnt}</span>
                    )}
                  </label>
                );
              })}
            </div>
          </aside>

          {/* Main Stage */}
          <div className="vet-gcal-stage">
            <div className="vet-gcal-toolbar">
              <div className="vet-gcal-toolbar-left">
                <Button size="sm" variant="secondary" onClick={() => setFocusDate(todayYmd)}>
                  Dnes
                </Button>
                <button
                  type="button"
                  className="vet-datepicker-nav-btn"
                  onClick={() => navigateRange(-1)}
                  aria-label="Předchozí období"
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  type="button"
                  className="vet-datepicker-nav-btn"
                  onClick={() => navigateRange(1)}
                  aria-label="Další období"
                >
                  <ChevronRight size={16} />
                </button>
                <h2 className="vet-gcal-range-title">{rangeHeading}</h2>
              </div>

              <div className="vet-gcal-view-switch" role="tablist" aria-label="Režim zobrazení kalendáře">
                {(
                  [
                    { id: 'day', label: 'Den' },
                    { id: 'week', label: 'Týden' },
                    { id: 'month', label: 'Měsíc' },
                    { id: 'agenda', label: 'Agenda' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    role="tab"
                    aria-selected={viewMode === m.id}
                    className={`vet-gcal-view-btn ${viewMode === m.id ? 'vet-gcal-view-btn-active' : ''}`}
                    onClick={() => setViewMode(m.id)}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {viewMode === 'week' && renderTimeGrid(weekDays)}
            {viewMode === 'day' && renderTimeGrid([focusDate])}

            {viewMode === 'month' && (
              <div className="vet-gcal-month-grid">
                {DOW_SHORT.map((d) => (
                  <div key={d} className="vet-gcal-month-dow">
                    {d}
                  </div>
                ))}
                {monthCells.map((cell) => {
                  const evs = eventsByDay.get(cell.ymd) ?? [];
                  const isToday = cell.ymd === todayYmd;
                  return (
                    <div
                      key={cell.ymd}
                      className="vet-gcal-month-cell"
                      style={{ opacity: cell.inMonth ? 1 : 0.48 }}
                      onClick={() => openCreateDrawer({ date: cell.ymd })}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span
                          className={`vet-gcal-day-num ${isToday ? 'vet-gcal-day-num-today' : ''}`}
                          style={{ width: 26, height: 26, fontSize: 13 }}
                        >
                          {Number(cell.ymd.slice(8, 10))}
                        </span>
                      </div>
                      {evs.slice(0, 3).map((ev) => {
                        const meta = LAYER_META[ev.layer] ?? LAYER_META.vet_work;
                        const matched = resolveEventPatients(ev);
                        const sp = matched[0]?.speciesName;
                        return (
                          <button
                            key={ev.id}
                            type="button"
                            className="vet-gcal-chip"
                            onClick={(e) => {
                              e.stopPropagation();
                              openEditDrawer(ev);
                            }}
                            style={{
                              background: meta.bg,
                              color: '#1b1b1b',
                              borderLeft: `3px solid ${meta.border}`,
                            }}
                            title={`${ev.title}${sp ? ` (${sp})` : ''}`}
                          >
                            {ev.allDay ? '' : `${ev.startAt.slice(11, 16)} `}
                            <strong>{ev.title}</strong>
                            {sp ? ` · ${sp}` : ''}
                          </button>
                        );
                      })}
                      {evs.length > 3 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setFocusDate(cell.ymd);
                            setViewMode('day');
                          }}
                          style={{
                            border: 'none',
                            background: 'transparent',
                            color: '#6358de',
                            fontSize: 12,
                            fontWeight: 600,
                            textAlign: 'left',
                            cursor: 'pointer',
                            padding: '2px 4px',
                          }}
                        >
                          +{evs.length - 3} další
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {viewMode === 'agenda' && (
              <div style={{ padding: 20 }}>
                <DataTable
                  rows={filteredEvents}
                  rowKey={(e) => e.id}
                  emptyText="Pro zvolené vrstvy a filtr nejsou naplánované žádné události."
                  onRowClick={openEditDrawer}
                  columns={[
                    {
                      key: 'when',
                      header: 'Datum a čas',
                      numeric: true,
                      render: (e) => (
                        <div>
                          <strong>{formatDateCz(e.startAt.slice(0, 10))}</strong>
                          <div style={{ fontSize: 13, color: 'var(--vet-text-muted)' }}>
                            {e.allDay
                              ? 'Celý den'
                              : `${e.startAt.slice(11, 16)}–${e.endAt.slice(11, 16)}`}
                            {e.travelMinutesBefore ? ` (+${e.travelMinutesBefore} min přejezd)` : ''}
                          </div>
                        </div>
                      ),
                    },
                    {
                      key: 'title',
                      header: 'Událost / Zastávka',
                      render: (e) => (
                        <div>
                          <div style={{ fontWeight: 600 }}>{applyCzechTypography(e.title)}</div>
                          {(e.description || e.address) && (
                            <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)', marginTop: 3 }}>
                              {e.address ? `${e.address} · ` : ''}
                              {e.description ?? ''}
                            </div>
                          )}
                        </div>
                      ),
                    },
                    {
                      key: 'species',
                      header: 'Druh / Zvíře',
                      render: (e) => {
                        const matched = resolveEventPatients(e);
                        if (matched.length === 0) {
                          return <span style={{ color: 'var(--vet-text-subtle)' }}>—</span>;
                        }
                        const sp = Array.from(new Set(matched.map((p) => p.speciesName))).join(', ');
                        const cats = Array.from(
                          new Set(matched.map((p) => CATEGORY_SHORT_LABELS[p.category]))
                        ).join(', ');
                        return (
                          <div>
                            <div style={{ fontWeight: 600 }}>{sp}</div>
                            <div style={{ fontSize: 13, color: 'var(--vet-text-muted)' }}>
                              {cats} · {matched.map((p) => p.name).join(', ')}
                            </div>
                          </div>
                        );
                      },
                    },
                    {
                      key: 'layer',
                      header: 'Kalendář & Typ',
                      render: (e) => (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <Badge tone={e.isPrivate ? 'warning' : 'info'}>
                            {formatCalendarLayer(e.layer)}
                          </Badge>
                          {e.includeInRoute && (
                            <span style={{ fontSize: 12, color: '#02835c', fontWeight: 600 }}>
                              V trase (OSRM)
                            </span>
                          )}
                        </div>
                      ),
                    },
                    {
                      key: 'prio',
                      header: 'Priorita',
                      render: (e) => (
                        <Badge
                          tone={
                            e.priority === 'urgent'
                              ? 'danger'
                              : e.priority === 'today'
                                ? 'warning'
                                : 'neutral'
                          }
                        >
                          {formatPriority(e.priority)}
                        </Badge>
                      ),
                    },
                  ]}
                />
              </div>
            )}
          </div>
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
              render: (r) => {
                const pat = r.patientId ? patientMap.get(r.patientId) : undefined;
                return (
                  <div>
                    <div style={{ fontWeight: 600 }}>
                      {clientMap.get(r.clientId)?.displayName ?? r.clientId}
                      {pat ? ` — ${pat.name} (${pat.speciesName})` : ''}
                    </div>
                    <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)', marginTop: 3 }}>
                      {applyCzechTypography(r.reason)}
                    </div>
                  </div>
                );
              },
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
          title="Optimalizace trasy výjezdů včetně soukromých zastávek"
          subtitle="Výpočet pořadí zastávek (OSRM) se zahrnutím soukromých událostí označených „V trase“ a automatickým dělením výjezdného ve společné stáji."
          action={
            <Button onClick={handleOptimizeRoute}>
              <Navigation size={15} /> Spočítat optimální trasu
            </Button>
          }
        >
          <div
            style={{
              display: 'flex',
              gap: 20,
              flexWrap: 'wrap',
              alignItems: 'center',
              marginBottom: 20,
              paddingBottom: 16,
              borderBottom: '1px solid var(--vet-border-subtle)',
            }}
          >
            <Switch
              checked={routeIncludePrivate}
              onChange={setRouteIncludePrivate}
              label="Započítat soukromé události označené pro trasu"
            />
            <div style={{ width: 220 }}>
              <DatePicker
                value={routeDateFilter}
                onChange={setRouteDateFilter}
                placeholder="Všechny dny (nebo filtr data)"
              />
            </div>
            {routeDateFilter && (
              <Button size="sm" variant="tertiary" onClick={() => setRouteDateFilter('')}>
                Zrušit filtr data
              </Button>
            )}
          </div>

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
                  {
                    key: 'type',
                    header: 'Typ zastávky',
                    render: (s) =>
                      s.stopType === 'private' ? (
                        <Badge tone="warning">Soukromá zastávka</Badge>
                      ) : (
                        <Badge tone="info">Výjezd ke klientovi</Badge>
                      ),
                  },
                  {
                    key: 'lbl',
                    header: 'Zastávka',
                    render: (s) => (
                      <div>
                        <strong>{s.label}</strong>
                        {s.scheduledTime && (
                          <div style={{ fontSize: 13, color: 'var(--vet-text-muted)' }}>
                            Čas v kalendáři: {s.scheduledTime}
                          </div>
                        )}
                      </div>
                    ),
                  },
                  { key: 'km', header: 'Úsek (km)', numeric: true, render: (s) => `${s.distanceKmFromPrev} km` },
                  { key: 'min', header: 'Doba jízdy', numeric: true, render: (s) => `${s.travelMinutesFromPrev} min` },
                  {
                    key: 'share',
                    header: 'Podíl výjezdného',
                    numeric: true,
                    render: (s) =>
                      s.stopType === 'private' ? (
                        <span style={{ color: 'var(--vet-text-muted)' }}>— (soukromé)</span>
                      ) : (
                        `${Math.round(s.sharedFeeFactor * 100)} %`
                      ),
                  },
                ]}
              />
            </div>
          ) : (
            <div style={{ color: 'var(--vet-text-muted)', padding: '20px 0' }}>
              Kliknutím na <strong>Spočítat optimální trasu</strong> vypočítáte pořadí veterinárních výjezdů i označených soukromých zastávek z výchozí základny v Benešově.
            </div>
          )}
        </Card>
      )}

      {subTab === 'google' && (
        <div style={{ display: 'grid', gap: 24, maxWidth: 920 }}>
          <Card
            title="Živé odběrové kanály (Webcal / Google Calendar URL)"
            subtitle="Vložte adresu do Google Kalendáře („Přidat kalendář → Z adresy URL“), Apple Kalendáře nebo Outlooku. Každé zvíře může mít vlastní samostatný kanál."
          >
            {syncConfig && feedBasePath ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div
                  style={{
                    padding: 14,
                    borderRadius: 12,
                    border: '1px solid var(--vet-border)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 12,
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontWeight: 600 }}>Kompletní kalendář praxe (všechny vrstvy)</div>
                    <code style={{ fontSize: 12.5, color: 'var(--vet-text-muted)', wordBreak: 'break-all' }}>
                      {`${apiOrigin}${feedBasePath}`}
                    </code>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => copyFeedUrl('all', `${apiOrigin}${feedBasePath}`)}
                  >
                    {copiedFeedKey === 'all' ? <Check size={14} /> : <Copy size={14} />}
                    {copiedFeedKey === 'all' ? 'Zkopírováno' : 'Kopírovat URL'}
                  </Button>
                </div>

                <div
                  style={{
                    padding: 14,
                    borderRadius: 12,
                    border: '1px solid var(--vet-border)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 12,
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontWeight: 600 }}>
                      Sdílený týmový kanál (soukromé události skryté jako „Obsazeno“)
                    </div>
                    <code style={{ fontSize: 12.5, color: 'var(--vet-text-muted)', wordBreak: 'break-all' }}>
                      {`${apiOrigin}${feedBasePath}?scope=work`}
                    </code>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => copyFeedUrl('work', `${apiOrigin}${feedBasePath}?scope=work`)}
                  >
                    {copiedFeedKey === 'work' ? <Check size={14} /> : <Copy size={14} />}
                    {copiedFeedKey === 'work' ? 'Zkopírováno' : 'Kopírovat URL'}
                  </Button>
                </div>

                <div
                  style={{
                    padding: 14,
                    borderRadius: 12,
                    border: '1px solid var(--vet-border)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                  }}
                >
                  <div style={{ fontWeight: 600 }}>Samostatný kalendář konkrétního zvířete</div>
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                    <div style={{ flex: 1, minWidth: 240 }}>
                      <Select
                        searchable
                        clearable
                        searchPlaceholder="Vyberte zvíře…"
                        value={syncPatientSelectId}
                        onChange={(e) => setSyncPatientSelectId(e.target.value)}
                      >
                        <option value="">Vyberte zvíře…</option>
                        {patients.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} — {p.speciesName}
                          </option>
                        ))}
                      </Select>
                    </div>
                    {syncPatientSelectId && (
                      <>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() =>
                            copyFeedUrl(
                              'pet',
                              `${apiOrigin}${feedBasePath}?patientId=${encodeURIComponent(syncPatientSelectId)}`
                            )
                          }
                        >
                          {copiedFeedKey === 'pet' ? <Check size={14} /> : <Copy size={14} />}
                          {copiedFeedKey === 'pet' ? 'Zkopírováno' : 'Kopírovat Webcal zvířete'}
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => handleDownloadIcs(syncPatientSelectId)}
                        >
                          <Download size={14} /> Stáhnout .ics
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div style={{ color: 'var(--vet-text-muted)' }}>Načítám token kalendáře…</div>
            )}
          </Card>

          <Card
            title="Import z Google Kalendáře / souboru .ics"
            subtitle="Nahrajte exportovaný soubor .ics z Google Kalendáře nebo vložte jeho obsah. Duplicity se automaticky přeskočí podle UID."
          >
            <form onSubmit={handleImportIcs} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '8px 14px',
                    borderRadius: 12,
                    border: '1px solid var(--vet-border)',
                    cursor: 'pointer',
                    fontSize: 14,
                    fontWeight: 600,
                  }}
                >
                  <Upload size={15} /> Nahrát soubor .ics
                  <input
                    type="file"
                    accept=".ics,text/calendar"
                    style={{ display: 'none' }}
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const txt = await file.text();
                      setIcsImportText(txt);
                    }}
                  />
                </label>
                <div style={{ width: 240 }}>
                  <Select
                    value={icsImportLayer}
                    onChange={(e) => setIcsImportLayer(e.target.value as CalendarLayer)}
                  >
                    <option value="personal">Importovat jako: Soukromé události</option>
                    <option value="vet_work">Importovat jako: Pracovní výjezdy</option>
                    <option value="tasks">Importovat jako: Úkoly a připomínky</option>
                    <option value="team">Importovat jako: Tým</option>
                  </Select>
                </div>
              </div>

              <Field label="Obsah .ics (RFC 5545)">
                <Textarea
                  value={icsImportText}
                  onChange={(e) => setIcsImportText(e.target.value)}
                  placeholder="BEGIN:VCALENDAR&#10;VERSION:2.0&#10;BEGIN:VEVENT&#10;..."
                />
              </Field>
              <div>
                <Button type="submit" disabled={saving || !icsImportText.trim()}>
                  <Upload size={15} /> Importovat události do kalendáře
                </Button>
              </div>
            </form>
          </Card>

          {syncConfig && (
            <Card
              title="Příprava na obousměrné živé OAuth2 napojení (Google Calendar API v3)"
              subtitle="Uložte cílový kalendář a pravidla ochrany soukromí pro budoucí automatickou synchronizaci v pozadí."
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 560 }}>
                <Switch
                  checked={syncConfig.enabled}
                  onChange={(val) => setSyncConfig((p) => (p ? { ...p, enabled: val } : p))}
                  label="Aktivovat přípravu na automatickou synchronizaci s Google Kalendářem"
                />
                <Field label="ID kalendáře v Google (např. primary nebo Ordinace@group.calendar.google.com)">
                  <Input
                    value={syncConfig.calendarId}
                    onChange={(e) =>
                      setSyncConfig((p) => (p ? { ...p, calendarId: e.target.value } : p))
                    }
                  />
                </Field>
                <Field label="Směr synchronizace">
                  <Select
                    value={syncConfig.direction}
                    onChange={(e) =>
                      setSyncConfig((p) => (p ? { ...p, direction: e.target.value as any } : p))
                    }
                  >
                    <option value="two_way">Obousměrná (Vet360 ↔ Google Calendar)</option>
                    <option value="export_only">Pouze odesílat z Vet360 do Google</option>
                    <option value="import_only">Pouze číst soukromé blokace z Google</option>
                  </Select>
                </Field>
                <Switch
                  checked={syncConfig.maskPrivateAsBusy}
                  onChange={(val) =>
                    setSyncConfig((p) => (p ? { ...p, maskPrivateAsBusy: val } : p))
                  }
                  label="Skrýt detaily soukromých událostí v týmovém exportu („Obsazeno“)"
                />
                <Switch
                  checked={syncConfig.includePatientCalendars}
                  onChange={(val) =>
                    setSyncConfig((p) => (p ? { ...p, includePatientCalendars: val } : p))
                  }
                  label="Generovat samostatné .ics / Webcal kanály i pro jednotlivá zvířata"
                />
                <Field label="Google OAuth Client ID (volitelné, pro produkční nasazení)">
                  <Input
                    value={syncConfig.oauthClientId ?? ''}
                    onChange={(e) =>
                      setSyncConfig((p) => (p ? { ...p, oauthClientId: e.target.value } : p))
                    }
                    placeholder="xxxx.apps.googleusercontent.com"
                  />
                </Field>
                <div>
                  <Button onClick={handleSaveGoogleSync} disabled={saving}>
                    <RefreshCw size={15} /> Uložit nastavení Google Sync
                  </Button>
                </div>
              </div>
            </Card>
          )}
        </div>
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

      {/* SlideoutDrawer: Create / Edit Calendar Event (100% single-column Brevo fields) */}
      <SlideoutDrawer
        open={eventDrawerOpen}
        title={editingEventId ? 'Upravit událost kalendáře' : 'Nová událost kalendáře'}
        onClose={() => setEventDrawerOpen(false)}
        footer={
          <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', gap: 10 }}>
            <div>
              {editingEventId && (
                <Button type="button" variant="danger" onClick={handleDeleteEvent} disabled={saving}>
                  <Trash2 size={15} /> Smazat
                </Button>
              )}
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <Button type="button" variant="tertiary" onClick={() => setEventDrawerOpen(false)}>
                Zrušit
              </Button>
              <Button type="submit" form="m02-event-form" disabled={saving || !evTitle.trim()}>
                {editingEventId ? 'Uložit změny' : 'Vytvořit událost'}
              </Button>
            </div>
          </div>
        }
      >
        <form
          id="m02-event-form"
          onSubmit={handleSaveEvent}
          style={{ display: 'flex', flexDirection: 'column', gap: 16 }}
        >
          <Field label="Typ události">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
              {(
                [
                  { id: 'field_visit', label: 'Výjezd do terénu', icon: <Car size={15} /> },
                  { id: 'clinic', label: 'Ordinace / stáj', icon: <Stethoscope size={15} /> },
                  { id: 'private', label: 'Soukromá událost', icon: <Lock size={15} /> },
                  { id: 'task', label: 'Úkol / připomínka', icon: <ListTodo size={15} /> },
                ] as const
              ).map((k) => {
                const active = evKind === k.id;
                return (
                  <button
                    key={k.id}
                    type="button"
                    onClick={() => {
                      setEvKind(k.id);
                      if (k.id === 'private') {
                        setEvLayer('personal');
                      } else if (k.id === 'task') {
                        setEvLayer('tasks');
                      } else if (evLayer === 'personal' || evLayer === 'tasks') {
                        setEvLayer('vet_work');
                      }
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      padding: '10px 12px',
                      borderRadius: 12,
                      border: `1.5px solid ${active ? '#6358de' : 'var(--vet-border)'}`,
                      background: active ? '#efeefc' : 'var(--vet-surface)',
                      color: active ? '#6358de' : 'var(--vet-text)',
                      fontWeight: active ? 600 : 500,
                      fontFamily: 'inherit',
                      fontSize: 14,
                      cursor: 'pointer',
                    }}
                  >
                    {k.icon} {k.label}
                  </button>
                );
              })}
            </div>
          </Field>

          <Field label="Název události" required>
            <Input
              value={evTitle}
              onChange={(e) => setEvTitle(e.target.value)}
              placeholder={
                evKind === 'private'
                  ? 'Např. Servis auta / Vyzvednutí ze školy'
                  : 'Např. Výjezd: Kolika u klisny Bety'
              }
              required
            />
          </Field>

          <Field label="Kalendář (vrstva)">
            <Select
              value={evLayer}
              onChange={(e) => setEvLayer(e.target.value as CalendarLayer)}
            >
              {(Object.keys(LAYER_META) as CalendarLayer[]).map((l) => (
                <option key={l} value={l}>
                  {LAYER_META[l].label}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Datum" required>
            <DatePicker value={evDate} onChange={setEvDate} required />
          </Field>

          <Switch checked={evAllDay} onChange={setEvAllDay} label="Celodenní událost" />

          {!evAllDay && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <Field label="Začátek" required>
                <Input
                  type="time"
                  value={evStartTime}
                  onChange={(e) => setEvStartTime(e.target.value)}
                  required
                />
              </Field>
              <Field label="Konec" required>
                <Input
                  type="time"
                  value={evEndTime}
                  onChange={(e) => setEvEndTime(e.target.value)}
                  required
                />
              </Field>
            </div>
          )}

          {evKind !== 'private' && (
            <>
              <Field label="Klient / Stáj">
                <Select
                  searchable
                  clearable
                  searchPlaceholder="Hledat klienta…"
                  value={evClientId}
                  onChange={(e) => setEvClientId(e.target.value)}
                >
                  <option value="">Bez vazby na klienta</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.displayName} ({c.billingAddress.city})
                    </option>
                  ))}
                </Select>
              </Field>

              <Field label="Zvíře (pacient)">
                <Select
                  searchable
                  clearable
                  searchPlaceholder="Hledat zvíře nebo druh…"
                  value={evPatientId}
                  onChange={(e) => setEvPatientId(e.target.value)}
                >
                  <option value="">Bez konkrétního zvířete</option>
                  {patients
                    .filter((p) => !evClientId || p.clientId === evClientId)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} — {p.speciesName} ({CATEGORY_SHORT_LABELS[p.category]})
                      </option>
                    ))}
                </Select>
              </Field>

              {evPatientId && patientMap.get(evPatientId) && onOpenPatient && (
                <div>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      const pat = patientMap.get(evPatientId);
                      if (pat) {
                        setEventDrawerOpen(false);
                        onOpenPatient(pat);
                      }
                    }}
                  >
                    <ExternalLink size={14} /> Otevřít profil zvířete
                  </Button>
                </div>
              )}

              <Field label="Přejezd předem (minuty)">
                <Input
                  type="number"
                  value={evTravelMin}
                  onChange={(e) => setEvTravelMin(e.target.value)}
                  placeholder="Např. 20"
                />
              </Field>
            </>
          )}

          {evKind === 'private' && (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 14,
                padding: 14,
                borderRadius: 12,
                border: '1px solid var(--vet-border)',
                background: '#fffdf6',
              }}
            >
              <Switch
                checked={evIncludeInRoute}
                onChange={setEvIncludeInRoute}
                label="Započítat tuto soukromou zastávku do výpočtu tras (OSRM)"
              />
              <Field label="Adresa zastávky">
                <Input
                  value={evAddress}
                  onChange={(e) => setEvAddress(e.target.value)}
                  placeholder="Např. Benešov – Táborská 12"
                />
              </Field>
              {evIncludeInRoute && (
                <>
                  <Field label="Rychlé souřadnice obce">
                    <Select
                      searchable
                      clearable
                      searchPlaceholder="Vyberte město…"
                      value=""
                      onChange={(e) => {
                        const preset = QUICK_CZ_PRESETS.find((x) => x.label === e.target.value);
                        if (preset) {
                          setEvGpsLat(String(preset.lat));
                          setEvGpsLng(String(preset.lng));
                          if (!evAddress.trim()) setEvAddress(preset.label);
                        }
                      }}
                    >
                      <option value="">Předvyplnit GPS podle města…</option>
                      {QUICK_CZ_PRESETS.map((p) => (
                        <option key={p.label} value={p.label}>
                          {p.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                    <Field label="GPS Šířka (Lat)">
                      <Input
                        value={evGpsLat}
                        onChange={(e) => setEvGpsLat(e.target.value)}
                        placeholder="49.784"
                      />
                    </Field>
                    <Field label="GPS Délka (Lng)">
                      <Input
                        value={evGpsLng}
                        onChange={(e) => setEvGpsLng(e.target.value)}
                        placeholder="14.691"
                      />
                    </Field>
                  </div>
                </>
              )}
            </div>
          )}

          <Field label="Priorita">
            <Select
              value={evPriority}
              onChange={(e) => setEvPriority(e.target.value as any)}
            >
              <option value="normal">Běžná</option>
              <option value="today">Dnes</option>
              <option value="urgent">Akutní</option>
            </Select>
          </Field>

          {editingEventId && (
            <Switch
              checked={evCompleted}
              onChange={setEvCompleted}
              label="Označit jako splněno / vyřízeno"
            />
          )}

          <Field label="Poznámka">
            <Textarea
              value={evDescription}
              onChange={(e) => setEvDescription(e.target.value)}
              placeholder="Doplňující poznámky k výjezdu, úkolu nebo zastávce…"
            />
          </Field>
        </form>
      </SlideoutDrawer>

      {/* SlideoutDrawer: Block Unavailable Dates */}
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
