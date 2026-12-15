import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bell,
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
  Mail,
  MapPin,
  MoreVertical,
  Navigation,
  PanelLeft,
  Phone,
  Plus,
  RefreshCw,
  Stethoscope,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  applyCzechTypography,
  formatContactChannelHref,
  resolveContactEmails,
  resolveContactPhones,
  SOCIAL_PLATFORM_LABELS,
  type CalendarEvent,
  type CalendarEventKind,
  type Client,
  type CustomCalendarDef,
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
  formatClientType,
  formatDateCz,
  formatPriority,
  formatRequestStatus,
  Input,
  PageHeader,
  resolveApiBaseUrl,
  Select,
  SlideoutDrawer,
  SpeciesIcon,
  Switch,
  Textarea,
  UnderlineTabs,
  type createApiClient,
} from '@vet360/ui';
import { RouteMap } from './RouteMap.js';
import { RouteStopTable, type ScheduledRouteStopRow } from './RouteStopTable.js';
import {
  buildGoogleMapsMultiStopUrl,
  reverseGeocodeCzech,
  searchCzechAddresses,
} from './routing.js';
import type {
  BusinessHours,
  OptimizedRouteStop,
  RouteOptimizationResult,
  UnavailableDate,
  VisitRequest,
} from './types.js';

type CalendarViewMode = 'day' | 'week' | 'month' | 'agenda';

const QUICK_CZ_PRESETS = [
  { label: 'Benešov – centrum', lat: 49.7815, lng: 14.6869 },
  { label: 'Vlašim', lat: 49.7066, lng: 14.8986 },
  { label: 'Říčany', lat: 49.9917, lng: 14.6542 },
  { label: 'Sedlčany', lat: 49.6606, lng: 14.4264 },
  { label: 'Praha – Chodov', lat: 50.0315, lng: 14.4922 },
  { label: 'Tábor', lat: 49.4144, lng: 14.6578 },
];

const CALENDAR_COLOR_PALETTE = [
  { color: 'var(--vet-iris)', bg: 'var(--vet-iris-soft)' },
  { color: '#0b996f', bg: '#effaf7' },
  { color: '#d97706', bg: '#fef3c7' },
  { color: '#2563eb', bg: '#eff6ff' },
  { color: '#cf1a3b', bg: '#ffecee' },
  { color: '#0d9488', bg: '#f0fdfa' },
  { color: '#7c3aed', bg: '#f5f3ff' },
];

const HOURS = Array.from({ length: 14 }, (_, i) => i + 7); // 07:00 .. 20:00
const HOUR_HEIGHT = 76;
const DOW_SHORT = ['Po', 'Út', 'St', 'Čt', 'Pá', 'So', 'Ne'];
const DOW_FULL: Record<number, string> = {
  1: 'Pondělí',
  2: 'Úterý',
  3: 'Středa',
  4: 'Čtvrtek',
  5: 'Pátek',
  6: 'Sobota',
  7: 'Neděle',
};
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
  const dow = (d.getDay() + 6) % 7;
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

function shortSpecies(speciesName: string): string {
  const clean = speciesName.split(/[/(]/)[0].trim();
  const words = clean.split(/\s+/).filter(Boolean);
  return words.slice(0, 2).join(' ');
}

function getSpeciesIcon(p: Patient): string {
  const s = formatNorm(p.speciesName);
  if (p.category === 'EQUINE' || s.includes('kun')) return '🐴';
  if (s.includes('pes')) return '🐶';
  if (s.includes('kock')) return '🐱';
  if (p.category === 'LIVESTOCK') {
    if (s.includes('ovc') || s.includes('koz')) return '🐑';
    if (s.includes('prase')) return '🐷';
    if (s.includes('kur') || s.includes('slep')) return '🐔';
    return '🐄';
  }
  if (p.category === 'EXOTIC') {
    if (s.includes('papous') || s.includes('ptak')) return '🦜';
    return '🦎';
  }
  if (p.category === 'WILDLIFE') return '🦔';
  return '🐾';
}

export const CalendarRoutesWorkspace: React.FC<{
  api: ReturnType<typeof createApiClient>;
  clients: Client[];
  patients?: Patient[];
  calendar: CalendarEvent[];
  onRefreshCore: () => Promise<void>;
  onOpenPatient?: (patient: Patient) => void;
  onOpenClient?: (client: Client) => void;
  mode?: 'calendar' | 'routes' | 'all';
}> = ({
  api,
  clients,
  patients = [],
  calendar,
  onRefreshCore,
  onOpenPatient,
  onOpenClient,
  mode = 'all',
}) => {
  const todayYmd = useMemo(() => toYmd(new Date()), []);
  const [requests, setRequests] = useState<VisitRequest[]>([]);
  const [unavailable, setUnavailable] = useState<UnavailableDate[]>([]);
  const [businessHours, setBusinessHours] = useState<BusinessHours[]>([]);
  const [calendars, setCalendars] = useState<CustomCalendarDef[]>([]);
  const [syncConfig, setSyncConfig] = useState<GoogleCalendarSyncConfig | null>(null);
  const [feedBasePath, setFeedBasePath] = useState<string>('');

  // Auto-calculated route + interactive map state
  const [route, setRoute] = useState<RouteOptimizationResult | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [selectedAltId, setSelectedAltId] = useState('alt_0');
  const [routeIncludePrivate, setRouteIncludePrivate] = useState(true);
  const [routeDateFilter, setRouteDateFilter] = useState<string>('');
  const [extraClientIds, setExtraClientIds] = useState<string[]>([]);
  const [excludedClientIds, setExcludedClientIds] = useState<string[]>([]);
  const [waypoints, setWaypoints] = useState<Array<{ lat: number; lng: number }>>([]);
  const [customStopOrder, setCustomStopOrder] = useState<string[] | null>(null);
  const [departureTime, setDepartureTime] = useState<string>('08:00');
  const [defaultVisitMin, setDefaultVisitMin] = useState<number>(() => {
    if (typeof window === 'undefined') return 30;
    const saved = Number(window.localStorage.getItem('vet360:route-default-visit-min'));
    return Number.isFinite(saved) && saved >= 5 ? saved : 30;
  });
  const [speciesDisplayMode, setSpeciesDisplayMode] = useState<'names' | 'icons'>(() => {
    if (typeof window === 'undefined') return 'names';
    return window.localStorage.getItem('vet360:route-species-display') === 'icons'
      ? 'icons'
      : 'names';
  });
  const [travelFeeMode, setTravelFeeMode] = useState<'base100' | 'custom'>(() => {
    if (typeof window === 'undefined') return 'base100';
    return window.localStorage.getItem('vet360:route-travel-fee-mode') === 'custom'
      ? 'custom'
      : 'base100';
  });
  const [stopFeeShares, setStopFeeShares] = useState<Record<string, number>>({});
  const [stopDurationOverrides, setStopDurationOverrides] = useState<Record<string, number>>({});

  const [focusedStopState, setFocusedStopState] = useState<{
    stop: ScheduledRouteStopRow;
    lat: number;
    lng: number;
    nonce: number;
  } | null>(null);
  const [copiedField, setCopiedField] = useState<'address' | 'gps' | null>(null);
  const [inspectClientState, setInspectClientState] = useState<{
    client: Client;
    stop?: OptimizedRouteStop;
  } | null>(null);

  // Dedicated route stop planner drawer ("Naplánovat zastávku do trasy")
  const [routeStopDrawerOpen, setRouteStopDrawerOpen] = useState(false);
  const [rsKind, setRsKind] = useState<'client' | 'private'>('client');
  const [rsClientId, setRsClientId] = useState('');
  const [rsPatientIds, setRsPatientIds] = useState<string[]>([]);
  const [rsReason, setRsReason] = useState('');
  const [rsDate, setRsDate] = useState(todayYmd);
  const [rsTime, setRsTime] = useState('09:00');
  const [rsDuration, setRsDuration] = useState<number>(defaultVisitMin);
  const [rsAddress, setRsAddress] = useState('');
  const [rsLat, setRsLat] = useState('');
  const [rsLng, setRsLng] = useState('');
  const [rsError, setRsError] = useState<string | null>(null);
  const [rsSaving, setRsSaving] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('vet360:route-default-visit-min', String(defaultVisitMin));
    }
  }, [defaultVisitMin]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('vet360:route-species-display', speciesDisplayMode);
    }
  }, [speciesDisplayMode]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('vet360:route-travel-fee-mode', travelFeeMode);
    }
  }, [travelFeeMode]);

  const [subTab, setSubTab] = useState<'calendar' | 'requests' | 'route' | 'google' | 'unavailable'>(
    mode === 'routes' ? 'route' : 'calendar'
  );

  useEffect(() => {
    if (mode === 'routes') {
      setSubTab('route');
    } else if (mode === 'calendar') {
      setSubTab((prev) => (prev === 'route' ? 'calendar' : prev));
    }
  }, [mode]);
  const [viewMode, setViewMode] = useState<CalendarViewMode>('week');
  const [focusDate, setFocusDate] = useState<string>(todayYmd);
  const [miniMonthDate, setMiniMonthDate] = useState<{ year: number; month: number }>(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });

  const [activeLayers, setActiveLayers] = useState<Record<string, boolean>>({});
  const [activeAnimals, setActiveAnimals] = useState<Record<string, boolean>>({});

  // Calendar settings / create / share drawers
  const [calCreateOpen, setCalCreateOpen] = useState(false);
  const [newCalName, setNewCalName] = useState('');
  const [newCalColorIdx, setNewCalColorIdx] = useState(0);

  const [calSettingsTarget, setCalSettingsTarget] = useState<CustomCalendarDef | null>(null);
  const [editCalName, setEditCalName] = useState('');
  const [editCalColor, setEditCalColor] = useState('var(--vet-iris)');
  const [editCalBg, setEditCalBg] = useState('var(--vet-iris-soft)');
  const [editCalHidden, setEditCalHidden] = useState(false);

  const [animalShareTarget, setAnimalShareTarget] = useState<Patient | null>(null);

  // Event drawer state
  const [eventDrawerOpen, setEventDrawerOpen] = useState(false);
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [evKind, setEvKind] = useState<CalendarEventKind>('field_visit');
  const [evLayer, setEvLayer] = useState<string>('vet_work');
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
  const [blockRangeMode, setBlockRangeMode] = useState(false);
  const [blockStart, setBlockStart] = useState('');
  const [blockEnd, setBlockEnd] = useState('');
  const [blockReason, setBlockReason] = useState('');

  // Google & ICS state
  const [icsImportText, setIcsImportText] = useState('');
  const [icsImportLayer, setIcsImportLayer] = useState<string>('personal');
  const [copiedFeedKey, setCopiedFeedKey] = useState<string | null>(null);
  const [syncPatientSelectId, setSyncPatientSelectId] = useState('');

  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const [reqRes, unRes, bhRes, calDefRes, syncRes] = await Promise.all([
      api.get<{ requests: VisitRequest[] }>('/api/v1/m02/visit-requests'),
      api.get<{ unavailable: UnavailableDate[] }>('/api/v1/m02/unavailable'),
      api.get<{ hours: BusinessHours[] }>('/api/v1/m02/business-hours'),
      api.get<{ calendars: CustomCalendarDef[] }>('/api/v1/m02/calendars'),
      api
        .get<{ config: GoogleCalendarSyncConfig; feedBasePath: string }>('/api/v1/m02/google-sync')
        .catch(() => null),
    ]);
    setRequests(reqRes.requests);
    setUnavailable(unRes.unavailable);
    setBusinessHours(bhRes.hours);
    setCalendars(calDefRes.calendars);
    setActiveLayers((prev) => {
      const next = { ...prev };
      for (const c of calDefRes.calendars) {
        if (next[c.id] === undefined) {
          next[c.id] = !c.hidden;
        }
      }
      return next;
    });
    if (syncRes) {
      setSyncConfig(syncRes.config);
      setFeedBasePath(syncRes.feedBasePath);
    }
  }, [api]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  // Auto-calculate route whenever Plánování cesty or route controls change
  const computeRoute = useCallback(async () => {
    setRouteLoading(true);
    try {
      const depHr = Number(departureTime.slice(0, 2));
      const res = await api.post<RouteOptimizationResult>('/api/v1/m02/optimize-route', {
        includePrivate: routeIncludePrivate,
        date: routeDateFilter || undefined,
        extraClientIds,
        excludedClientIds,
        waypoints,
        orderedStopIds: customStopOrder ?? undefined,
        departureHour: Number.isFinite(depHr) ? depHr : 8,
        defaultVisitMinutes: defaultVisitMin,
      });
      setRoute(res);
      if (res.alternatives && res.alternatives.length > 0) {
        setSelectedAltId(res.alternatives[0].id);
      }
    } finally {
      setRouteLoading(false);
    }
  }, [
    api,
    customStopOrder,
    defaultVisitMin,
    departureTime,
    excludedClientIds,
    extraClientIds,
    routeDateFilter,
    routeIncludePrivate,
    waypoints,
  ]);

  useEffect(() => {
    if (mode === 'routes' || subTab === 'route') {
      void computeRoute();
    }
  }, [mode, subTab, computeRoute]);

  const clientMap = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients]);
  const patientMap = useMemo(() => new Map(patients.map((p) => [p.id, p])), [patients]);
  const calendarDefMap = useMemo(() => new Map(calendars.map((c) => [c.id, c])), [calendars]);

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

  // Animals that currently have >= 1 event -> shown automatically in Sidebar "Kalendáře zvířat"
  const activeAnimalCalendars = useMemo(() => {
    const counts = new Map<string, number>();
    for (const ev of calendar) {
      for (const p of resolveEventPatients(ev)) {
        counts.set(p.id, (counts.get(p.id) ?? 0) + 1);
      }
    }
    return patients
      .filter((p) => (counts.get(p.id) ?? 0) > 0)
      .map((p) => ({ patient: p, count: counts.get(p.id) ?? 0 }));
  }, [calendar, patients, resolveEventPatients]);

  const filteredEvents = useMemo(() => {
    return calendar.filter((ev) => {
      if (activeLayers[ev.layer] === false) return false;
      const matched = resolveEventPatients(ev);
      if (matched.length > 0) {
        const anyEnabled = matched.some((p) => activeAnimals[p.id] !== false);
        if (!anyEnabled) return false;
      }
      return true;
    });
  }, [calendar, activeLayers, activeAnimals, resolveEventPatients]);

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
    const counts: Record<string, number> = {};
    for (const ev of calendar) {
      counts[ev.layer] = (counts[ev.layer] ?? 0) + 1;
    }
    return counts;
  }, [calendar]);

  const getCalStyle = (layerId: string) => {
    const def = calendarDefMap.get(layerId);
    if (def) return { color: def.color, bg: def.bg, name: def.name };
    return { color: 'var(--vet-iris)', bg: 'var(--vet-iris-soft)', name: formatCalendarLayer(layerId) };
  };

  const openCreateDrawer = (prefill?: {
    date?: string;
    startTime?: string;
    kind?: CalendarEventKind;
  }) => {
    const kind = prefill?.kind ?? 'field_visit';
    setEditingEventId(null);
    setEvKind(kind);
    setEvLayer(
      kind === 'private'
        ? 'personal'
        : kind === 'task' || kind === 'reminder'
          ? 'tasks'
          : 'vet_work'
    );
    setEvTitle('');
    setEvDate(prefill?.date ?? focusDate);
    const st = prefill?.startTime ?? '09:00';
    setEvStartTime(st);
    const startHr = Math.min(22, (Number(st.slice(0, 2)) || 9) + 1);
    setEvEndTime(`${String(startHr).padStart(2, '0')}:${st.slice(3, 5) || '00'}`);
    setEvAllDay(false);
    setEvClientId('');
    setEvPatientId('');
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
            ? 'reminder'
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
      } else {
        await api.post('/api/v1/calendar', payload);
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
      await onRefreshCore();
    } finally {
      setSaving(false);
    }
  };

  const handleToggleCompleted = async (ev: CalendarEvent, stopEvent?: React.MouseEvent) => {
    stopEvent?.stopPropagation();
    await api.patch(`/api/v1/calendar/${ev.id}`, { isCompleted: !ev.isCompleted });
    await onRefreshCore();
  };

  const handleCreateCustomCalendar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCalName.trim()) return;
    setSaving(true);
    try {
      const pal = CALENDAR_COLOR_PALETTE[newCalColorIdx] ?? CALENDAR_COLOR_PALETTE[0];
      await api.post('/api/v1/m02/calendars', {
        name: newCalName.trim(),
        color: pal.color,
        bg: pal.bg,
      });
      setNewCalName('');
      setCalCreateOpen(false);
      await loadAll();
    } finally {
      setSaving(false);
    }
  };

  const handleSaveCalendarSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!calSettingsTarget) return;
    setSaving(true);
    try {
      await api.patch(`/api/v1/m02/calendars/${calSettingsTarget.id}`, {
        name: editCalName.trim() || calSettingsTarget.name,
        color: editCalColor,
        bg: editCalBg,
        hidden: editCalHidden,
      });
      setCalSettingsTarget(null);
      await loadAll();
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCustomCalendar = async () => {
    if (!calSettingsTarget || calSettingsTarget.isSystem) return;
    setSaving(true);
    try {
      await api.del(`/api/v1/m02/calendars/${calSettingsTarget.id}`);
      setCalSettingsTarget(null);
      await loadAll();
    } finally {
      setSaving(false);
    }
  };

  const handleDecision = async (id: string, status: 'approved' | 'rejected') => {
    await api.patch(`/api/v1/m02/visit-requests/${id}`, { status });
    setNotice(status === 'approved' ? 'Žádost byla potvrzena.' : 'Žádost byla odmítnuta.');
    await Promise.all([loadAll(), onRefreshCore()]);
  };

  const handleAddUnavailable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!blockStart) return;
    await api.post('/api/v1/m02/unavailable', {
      startDate: blockStart,
      endDate: blockRangeMode && blockEnd ? blockEnd : blockStart,
      reason: blockReason || 'Nedostupnost',
    });
    setBlockStart('');
    setBlockEnd('');
    setBlockReason('');
    setBlockDrawerOpen(false);
    setNotice('Nedostupnost byla uložena.');
    await loadAll();
  };

  const handleDeleteUnavailable = async (id: string) => {
    await api.del(`/api/v1/m02/unavailable/${id}`);
    await loadAll();
  };

  const handleSaveBusinessHours = async () => {
    setSaving(true);
    try {
      const res = await api.patch<{ hours: BusinessHours[] }>('/api/v1/m02/business-hours', {
        hours: businessHours,
      });
      setBusinessHours(res.hours);
      setNotice('Obvyklá provozní doba byla uložena.');
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadIcs = async (patientId?: string, layer?: string) => {
    const params = new URLSearchParams();
    if (patientId) params.set('patientId', patientId);
    if (layer) params.set('layer', layer);
    const qs = params.toString() ? `?${params.toString()}` : '';
    const res = await api.get<{ ics: string }>(`/api/v1/m02/calendar.ics${qs}`);
    const blob = new Blob([res.ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const pat = patientId ? patientMap.get(patientId) : undefined;
    a.download = pat
      ? `vet360-${formatNorm(pat.name).replace(/\s+/g, '-')}.ics`
      : layer
        ? `vet360-${layer}.ics`
        : 'vet360-kalendar.ics';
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
      setNotice(`Importováno ${res.importedCount} událostí (přeskočeno ${res.skippedCount}).`);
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
      setNotice('Nastavení synchronizace uloženo.');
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
    if (viewMode === 'day') return formatDateCz(focusDate);
    if (viewMode === 'week') return `${formatDateCz(weekDays[0])} – ${formatDateCz(weekDays[6])}`;
    const d = parseYmd(focusDate);
    return `${MONTHS_CZ[d.getMonth()]} ${d.getFullYear()}`;
  }, [viewMode, focusDate, weekDays]);

  const pendingReqCount = requests.filter((r) => r.status === 'pending').length;

  const apiOrigin =
    typeof window !== 'undefined'
      ? resolveApiBaseUrl((import.meta as any).env?.VITE_API_URL) || window.location.origin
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
            ? 'reminder'
            : 'field_visit');

    if (kind === 'private') {
      return (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontWeight: 600, whiteSpace: 'nowrap' }}>
          <Lock size={11} /> {compact ? 'Soukromé' : ev.includeInRoute ? 'Soukromé · Trasa' : 'Soukromé'}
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
    if (kind === 'reminder' || kind === 'alert') {
      return (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontWeight: 600, whiteSpace: 'nowrap' }}>
          <Bell size={11} /> Připomínka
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
                <div style={{ fontSize: 12, color: isToday ? 'var(--vet-iris)' : 'var(--vet-text-muted)', fontWeight: 600 }}>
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
                  const st = getCalStyle(ev.layer);
                  return (
                    <button
                      key={ev.id}
                      type="button"
                      className="vet-gcal-chip"
                      onClick={() => openEditDrawer(ev)}
                      style={{
                        background: st.bg,
                        color: st.color,
                        borderLeft: `3px solid ${st.color}`,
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
                  const st = getCalStyle(ev.layer);
                  const matchedPatients = resolveEventPatients(ev);
                  const speciesIcons = matchedPatients.map((p) => getSpeciesIcon(p)).join('');
                  const speciesText = Array.from(
                    new Set(matchedPatients.map((p) => shortSpecies(p.speciesName)))
                  ).join(', ');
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
                    ? Math.min(
                        (freeGapMin / 60) * HOUR_HEIGHT - 2,
                        Math.max(16, (travelMin / 60) * HOUR_HEIGHT)
                      )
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
                          background: matchedPatients.length > 0 ? '#f6fbf9' : st.bg,
                          borderLeft: `4px solid ${matchedPatients.length > 0 ? '#0b996f' : st.color}`,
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
                            color: st.color,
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
                              color: '#065f46',
                              fontWeight: 600,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                            title={speciesText}
                          >
                            <span>{speciesIcons}</span>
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

  const activeAltObj = route?.alternatives?.find((a) => a.id === selectedAltId) ?? route?.alternatives?.[0];

  const getVisitedPatientsForStop = useCallback(
    (stop: OptimizedRouteStop): Patient[] => {
      if (stop.stopType === 'private' || !stop.clientId) return [];
      const visited: Patient[] = [];
      const seen = new Set<string>();

      // Prefer backend-resolved scheduledPatientIds merged with matching calendar events
      if (Array.isArray(stop.scheduledPatientIds)) {
        for (const pid of stop.scheduledPatientIds) {
          const p = patientMap.get(pid);
          if (p && !seen.has(p.id)) {
            visited.push(p);
            seen.add(p.id);
          }
        }
      }

      for (const ev of calendar) {
        if (ev.isPrivate || ev.layer === 'personal') continue;
        if (routeDateFilter && ev.startAt.slice(0, 10) !== routeDateFilter) continue;
        const isVisit =
          ev.eventKind === 'field_visit' ||
          ev.eventKind === 'clinic' ||
          ev.layer === 'vet_work' ||
          ev.layer === 'client_portal' ||
          ev.layer === 'patient_timeline';
        if (!isVisit) continue;

        const directMatch = ev.clientId === stop.clientId;
        const resolved = resolveEventPatients(ev);
        const belongsToClient = directMatch || resolved.some((p) => p.clientId === stop.clientId);
        if (!belongsToClient) continue;

        for (const p of resolved) {
          if (p.clientId === stop.clientId && !seen.has(p.id)) {
            visited.push(p);
            seen.add(p.id);
          }
        }
      }

      return visited;
    },
    [calendar, patientMap, resolveEventPatients, routeDateFilter]
  );

  const routeSchedule = useMemo(() => {
    const rawStops = route?.stops ?? [];
    const [hh, mm] = departureTime.split(':').map((x) => Number(x));
    const depStartMin =
      Number.isFinite(hh) && Number.isFinite(mm) ? hh * 60 + mm : 8 * 60;
    const fmtMin = (totalMin: number) => {
      const m = ((Math.round(totalMin) % 1440) + 1440) % 1440;
      const hPart = String(Math.floor(m / 60)).padStart(2, '0');
      const mPart = String(m % 60).padStart(2, '0');
      return `${hPart}:${mPart}`;
    };

    let cursorMin = depStartMin;
    let totalDriveMin = 0;
    let totalVisitMin = 0;

    const rows = rawStops.map((stop) => {
      const arrivalMin = cursorMin + stop.travelMinutesFromPrev;
      const override = stopDurationOverrides[stop.id];
      const durationMin = Math.max(
        5,
        Math.round(
          override !== undefined ? override : stop.visitDurationMinutes ?? defaultVisitMin
        )
      );
      const departureMin = arrivalMin + durationMin;
      cursorMin = departureMin;
      totalDriveMin += stop.travelMinutesFromPrev;
      totalVisitMin += durationMin;
      return {
        ...stop,
        arrivalTime: fmtMin(arrivalMin),
        departureTime: fmtMin(departureMin),
        durationMin,
      };
    });

    const returnKm = activeAltObj?.returnKm ?? route?.returnKm ?? 0;
    const returnMinutes = activeAltObj?.returnMinutes ?? route?.returnMinutes ?? 0;
    totalDriveMin += returnMinutes;
    const arrivalHomeMin = cursorMin + returnMinutes;
    const totalFieldMin = Math.max(0, arrivalHomeMin - depStartMin);
    const fmtDur = (mins: number) => {
      if (mins < 60) return `${mins} min`;
      const h = Math.floor(mins / 60);
      const m = mins % 60;
      return m > 0 ? `${h} h ${m} min` : `${h} h`;
    };

    const arrivalHomeStr = fmtMin(arrivalHomeMin);

    return {
      rows,
      totalDriveMin,
      totalVisitMin,
      totalFieldMin,
      totalFieldLabel: fmtDur(totalFieldMin),
      endTime: arrivalHomeStr,
      returnLeg:
        rows.length > 0
          ? {
              km: returnKm,
              minutes: returnMinutes,
              arrivalTime: arrivalHomeStr,
              baseLabel: 'Návrat na základnu',
            }
          : undefined,
    };
  }, [
    activeAltObj?.returnKm,
    activeAltObj?.returnMinutes,
    defaultVisitMin,
    departureTime,
    route,
    stopDurationOverrides,
  ]);

  const openRouteStopDrawer = () => {
    setRsKind('client');
    setRsClientId('');
    setRsPatientIds([]);
    setRsReason('');
    setRsDate(routeDateFilter || focusDate || todayYmd);
    setRsTime(routeSchedule.rows.length > 0 ? routeSchedule.endTime : departureTime || '09:00');
    setRsDuration(defaultVisitMin);
    setRsAddress('');
    setRsLat('');
    setRsLng('');
    setRsError(null);
    setRouteStopDrawerOpen(true);
  };

  const handleSaveRouteStop = async (e: React.FormEvent) => {
    e.preventDefault();
    setRsError(null);

    if (rsKind === 'client' && !rsClientId) {
      setRsError('Vyberte klienta / stáj pro zastávku v trase.');
      return;
    }
    if (rsKind === 'private' && !rsAddress.trim()) {
      setRsError('Zadejte adresu nebo místo zastávky.');
      return;
    }

    const dur = Math.max(15, rsDuration);
    const [hh, mm] = (rsTime || '09:00').split(':').map((n) => Number(n));
    const startTotal = (Number.isFinite(hh) ? hh : 9) * 60 + (Number.isFinite(mm) ? mm : 0);
    const endTotal = startTotal + dur;
    const endHh = String(Math.floor(endTotal / 60) % 24).padStart(2, '0');
    const endMm = String(endTotal % 60).padStart(2, '0');

    setRsSaving(true);
    try {
      const selectedCli = rsClientId ? clientMap.get(rsClientId) : undefined;
      const selectedPatNames = rsPatientIds
        .map((pid) => patientMap.get(pid)?.name)
        .filter((x): x is string => Boolean(x));

      let parsedLat = rsLat.trim() ? Number(rsLat) : undefined;
      let parsedLng = rsLng.trim() ? Number(rsLng) : undefined;
      let resolvedAddress = rsAddress.trim();

      // Auto-geocode typed address via Nominatim when coordinates weren't picked from dropdown
      if (rsKind === 'private' && (!Number.isFinite(parsedLat) || !Number.isFinite(parsedLng)) && resolvedAddress) {
        const hits = await searchCzechAddresses(resolvedAddress);
        if (hits[0]) {
          parsedLat = hits[0].lat;
          parsedLng = hits[0].lng;
          resolvedAddress = hits[0].shortLabel;
        }
      }

      const title =
        rsKind === 'client'
          ? rsReason.trim() ||
            `Výjezd: ${
              selectedPatNames.length > 0
                ? selectedPatNames.join(', ')
                : selectedCli?.displayName ?? 'Klient'
            }`
          : rsReason.trim()
            ? `${resolvedAddress} (${rsReason.trim()})`
            : resolvedAddress;

      await api.post('/api/v1/m02/events', {
        layer: rsKind === 'private' ? 'personal' : 'vet_work',
        eventKind: rsKind === 'private' ? 'private' : 'field_visit',
        title,
        clientId: rsKind === 'client' ? rsClientId : undefined,
        patientId: rsKind === 'client' ? rsPatientIds[0] : undefined,
        startAt: `${rsDate || todayYmd}T${rsTime || '09:00'}:00`,
        endAt: `${rsDate || todayYmd}T${endHh}:${endMm}:00`,
        allDay: false,
        priority: 'normal',
        isPrivate: rsKind === 'private',
        includeInRoute: true,
        address:
          rsKind === 'private'
            ? resolvedAddress || 'Benešov'
            : selectedCli?.fieldAddress?.city || selectedCli?.billingAddress.city || undefined,
        gpsLat:
          rsKind === 'private'
            ? Number.isFinite(parsedLat)
              ? parsedLat
              : 49.7815
            : selectedCli?.gpsLat,
        gpsLng:
          rsKind === 'private'
            ? Number.isFinite(parsedLng)
              ? parsedLng
              : 14.6869
            : selectedCli?.gpsLng,
      });

      if (rsKind === 'client' && rsClientId) {
        setExcludedClientIds((prev) => prev.filter((id) => id !== rsClientId));
        setExtraClientIds((prev) => (prev.includes(rsClientId) ? prev : [...prev, rsClientId]));
        setStopDurationOverrides((prev) => ({ ...prev, [rsClientId]: dur }));
      }
      if (rsKind === 'private') {
        setRouteIncludePrivate(true);
      }

      setRouteStopDrawerOpen(false);
      await onRefreshCore();
      void computeRoute();
      setNotice('Zastávka byla přidána a trasa přepočítána.');
    } catch (err) {
      setRsError(err instanceof Error ? err.message : 'Nepodařilo se uložit zastávku.');
    } finally {
      setRsSaving(false);
    }
  };

  const handleCopyText = async (field: 'address' | 'gps', text: string) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(text);
      }
      setCopiedField(field);
      window.setTimeout(() => {
        setCopiedField((cur) => (cur === field ? null : cur));
      }, 2000);
    } catch {
      // Ignore clipboard failures in restricted environments
    }
  };

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [routeTableDrawerOpen, setRouteTableDrawerOpen] = useState(false);
  const [quickAddrQuery, setQuickAddrQuery] = useState('');
  const [addingQuickAddr, setAddingQuickAddr] = useState(false);

  const loadAddressAutocomplete = useCallback(async (q: string) => {
    const results = await searchCzechAddresses(q);
    return results.map((r) => ({
      value: r.shortLabel,
      label: r.shortLabel,
      subtitle: r.label !== r.shortLabel ? r.label : undefined,
      meta: { lat: r.lat, lng: r.lng, fullLabel: r.label },
    }));
  }, []);

  const handleQuickAddAddressStop = useCallback(
    async (addressLabel: string, lat: number, lng: number) => {
      setAddingQuickAddr(true);
      try {
        const ymd = routeDateFilter || todayYmd;
        await api.post('/api/v1/m02/events', {
          layer: 'personal',
          eventKind: 'private',
          title: addressLabel,
          startAt: `${ymd}T${departureTime || '08:00'}:00`,
          endAt: `${ymd}T${departureTime || '08:00'}:00`,
          allDay: false,
          priority: 'normal',
          isPrivate: true,
          includeInRoute: true,
          address: addressLabel,
          gpsLat: lat,
          gpsLng: lng,
        });
        setRouteIncludePrivate(true);
        setQuickAddrQuery('');
        await onRefreshCore();
        void computeRoute();
      } finally {
        setAddingQuickAddr(false);
      }
    },
    [api, computeRoute, departureTime, onRefreshCore, routeDateFilter, todayYmd]
  );

  const handleAddMapPointStop = useCallback(
    async (pt: { lat: number; lng: number }) => {
      const label = await reverseGeocodeCzech(pt.lat, pt.lng);
      await handleQuickAddAddressStop(label, pt.lat, pt.lng);
    },
    [handleQuickAddAddressStop]
  );

  const isFullBleed = mode === 'calendar' || mode === 'routes';

  return (
    <div className={isFullBleed ? 'vet-gcal-fullbleed' : undefined}>
      {isFullBleed ? (
        mode === 'calendar' && subTab !== 'calendar' ? (
          <div className="vet-gcal-topbar">
            <div className="vet-gcal-topbar-left">
              <Button size="sm" variant="secondary" onClick={() => setSubTab('calendar')}>
                <ChevronLeft size={15} /> Zpět na kalendář
              </Button>
              <strong style={{ fontSize: 16 }}>
                {subTab === 'requests'
                  ? 'Žádosti o výjezd'
                  : subTab === 'google'
                    ? 'Google Kalendář & Sync'
                    : 'Nedostupnost a blokace'}
              </strong>
            </div>
            <div className="vet-gcal-topbar-actions">
              <Button size="sm" variant="secondary" onClick={() => setBlockDrawerOpen(true)}>
                <CalendarOff size={15} /> Blokovat volno
              </Button>
            </div>
          </div>
        ) : null
      ) : (
        <>
          <PageHeader
            title={mode === 'routes' ? 'Plánování cesty' : 'Kalendáře & Trasy'}
            actions={
              mode === 'routes' ? (
                <Button onClick={openRouteStopDrawer}>
                  <Plus size={16} /> Naplánovat zastávku
                </Button>
              ) : (
                <>
                  <Button variant="secondary" onClick={() => handleDownloadIcs()}>
                    <Download size={16} /> Export .ics
                  </Button>
                  <Button variant="secondary" onClick={() => setBlockDrawerOpen(true)}>
                    <CalendarOff size={16} /> Blokovat volno
                  </Button>
                  <Button onClick={() => openCreateDrawer()}>
                    <Plus size={16} /> Nová událost
                  </Button>
                </>
              )
            }
          />
          {mode !== 'routes' && (
            <UnderlineTabs
              activeId={subTab}
              onChange={(id) => setSubTab(id as any)}
              tabs={[
                { id: 'calendar', label: 'Kalendář', count: filteredEvents.length },
                { id: 'requests', label: 'Žádosti o výjezd', count: pendingReqCount || undefined },
                ...(mode === 'all' ? [{ id: 'route', label: 'Optimalizace trasy' }] : []),
                { id: 'google', label: 'Google Kalendář & Sync' },
                { id: 'unavailable', label: 'Nedostupnost', count: unavailable.length },
              ]}
            />
          )}
        </>
      )}

      {notice && (
        <div style={{ margin: isFullBleed ? '10px 20px 0 20px' : '0 0 16px 0' }}>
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
            margin: isFullBleed ? '10px 20px 0 20px' : '0 0 16px 0',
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

      {subTab === 'calendar' && (
        <div className={`vet-gcal-shell ${isFullBleed && !sidebarOpen ? 'vet-gcal-shell-collapsed' : ''}`}>
          {/* Left Calendar Sidebar */}
          {(!isFullBleed || sidebarOpen) && (
          <aside className="vet-gcal-sidebar">
            <Button onClick={() => openCreateDrawer({ kind: 'field_visit' })} style={{ width: '100%' }}>
              <Plus size={16} /> Nová událost
            </Button>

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

            {/* Dynamic Animal Calendars — ONLY animals that have >= 1 event, right checkboxes, species icon */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 2,
                }}
              >
                <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--vet-text)' }}>
                  Kalendáře pacientů ({activeAnimalCalendars.length})
                </span>
              </div>
              {activeAnimalCalendars.length === 0 ? (
                <div style={{ fontSize: 12.5, color: 'var(--vet-text-muted)', padding: '2px 0' }}>
                  Žádný záznam v období
                </div>
              ) : (
                activeAnimalCalendars.map(({ patient, count }) => {
                  const checked = activeAnimals[patient.id] !== false;
                  return (
                    <div key={patient.id} className="vet-gcal-layer-row">
                      <span style={{ fontSize: 15, flexShrink: 0 }} title={patient.speciesName}>
                        {getSpeciesIcon(patient)}
                      </span>
                      <div
                        style={{ flex: 1, minWidth: 0, cursor: 'pointer' }}
                        onClick={() =>
                          setActiveAnimals((prev) => ({ ...prev, [patient.id]: !checked }))
                        }
                      >
                        <div
                          style={{
                            fontSize: 13.5,
                            fontWeight: 600,
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {patient.name}
                        </div>
                        <div style={{ fontSize: 11.5, color: 'var(--vet-text-muted)' }}>
                          {shortSpecies(patient.speciesName)} · {count}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="vet-gcal-layer-menu-btn"
                        aria-label={`Nastavení a sdílení kalendáře ${patient.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setAnimalShareTarget(patient);
                        }}
                      >
                        <MoreVertical size={14} />
                      </button>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setActiveAnimals((prev) => ({ ...prev, [patient.id]: !checked }))
                        }
                        aria-label={`Zobrazit kalendář pacienta ${patient.name}`}
                        style={{ width: 16, height: 16 }}
                      />
                    </div>
                  );
                })
              )}
            </div>

            {/* Moje kalendáře — right-aligned checkboxes + settings/share (⋮) + create (+) */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 2,
                }}
              >
                <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--vet-text)' }}>
                  Moje kalendáře
                </span>
                <button
                  type="button"
                  className="vet-tabs-scroll-btn"
                  aria-label="Přidat vlastní kalendář"
                  title="Přidat vlastní kalendář"
                  onClick={() => setCalCreateOpen(true)}
                >
                  <Plus size={14} />
                </button>
              </div>
              {calendars
                .filter((cal) => !cal.hidden)
                .map((cal) => {
                  const checked = activeLayers[cal.id] !== false;
                  const cnt = layerCounts[cal.id] ?? 0;
                  return (
                    <div key={cal.id} className="vet-gcal-layer-row">
                      <span className="vet-gcal-layer-dot" style={{ background: cal.color }} />
                      <span
                        style={{
                          flex: 1,
                          fontSize: 13.5,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          cursor: 'pointer',
                        }}
                        onClick={() =>
                          setActiveLayers((prev) => ({ ...prev, [cal.id]: !checked }))
                        }
                      >
                        {cal.name}
                      </span>
                      {cnt > 0 && (
                        <span style={{ fontSize: 12, color: 'var(--vet-text-muted)' }}>{cnt}</span>
                      )}
                      <button
                        type="button"
                        className="vet-gcal-layer-menu-btn"
                        aria-label={`Nastavení a sdílení kalendáře ${cal.name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setCalSettingsTarget(cal);
                          setEditCalName(cal.name);
                          setEditCalColor(cal.color);
                          setEditCalBg(cal.bg);
                          setEditCalHidden(Boolean(cal.hidden));
                        }}
                      >
                        <MoreVertical size={14} />
                      </button>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setActiveLayers((prev) => ({ ...prev, [cal.id]: !checked }))
                        }
                        aria-label={`Zobrazit kalendář ${cal.name}`}
                        style={{ width: 16, height: 16 }}
                      />
                    </div>
                  );
                })}
              {calendars.some((c) => c.hidden) && (
                <div style={{ marginTop: 4, fontSize: 12, color: 'var(--vet-text-muted)' }}>
                  Skryté ({calendars.filter((c) => c.hidden).length}):{' '}
                  {calendars
                    .filter((c) => c.hidden)
                    .map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={async () => {
                          await api.patch(`/api/v1/m02/calendars/${c.id}`, { hidden: false });
                          await loadAll();
                        }}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: 'var(--vet-iris)',
                          cursor: 'pointer',
                          padding: '0 4px',
                          fontSize: 12,
                        }}
                      >
                        {c.name}
                      </button>
                    ))}
                </div>
              )}
            </div>

            {isFullBleed && (
              <div
                style={{
                  marginTop: 'auto',
                  paddingTop: 12,
                  borderTop: '1px solid var(--vet-border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                }}
              >
                <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--vet-text-muted)', marginBottom: 4 }}>
                  Správa kalendáře
                </div>
                <button
                  type="button"
                  onClick={() => setSubTab('requests')}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '6px 8px',
                    borderRadius: 8,
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--vet-text)',
                    fontSize: 13.5,
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <span>Žádosti o výjezd</span>
                  {pendingReqCount > 0 && <Badge tone="info">{pendingReqCount}</Badge>}
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab('google')}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '6px 8px',
                    borderRadius: 8,
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--vet-text)',
                    fontSize: 13.5,
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <span>Google Kalendář & Sync</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab('unavailable')}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '6px 8px',
                    borderRadius: 8,
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--vet-text)',
                    fontSize: 13.5,
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <span>Nedostupnost</span>
                  {unavailable.length > 0 && <span style={{ fontSize: 12, color: 'var(--vet-text-muted)' }}>{unavailable.length}</span>}
                </button>
                <button
                  type="button"
                  onClick={() => setBlockDrawerOpen(true)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '6px 8px',
                    borderRadius: 8,
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--vet-text)',
                    fontSize: 13.5,
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <CalendarOff size={14} /> Blokovat volno
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadIcs()}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '6px 8px',
                    borderRadius: 8,
                    border: 'none',
                    background: 'transparent',
                    color: 'var(--vet-text)',
                    fontSize: 13.5,
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <Download size={14} /> Export .ics
                </button>
              </div>
            )}
          </aside>
          )}

          {/* Full-Height Calendar Stage */}
          <div className="vet-gcal-stage">
            <div className="vet-gcal-toolbar">
              <div className="vet-gcal-toolbar-left">
                {isFullBleed && (
                  <button
                    type="button"
                    className="vet-datepicker-nav-btn"
                    onClick={() => setSidebarOpen((v) => !v)}
                    aria-label={sidebarOpen ? 'Skrýt postranní panel' : 'Zobrazit postranní panel'}
                    title={sidebarOpen ? 'Skrýt postranní panel' : 'Zobrazit postranní panel'}
                  >
                    <PanelLeft size={16} />
                  </button>
                )}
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
                        const st = getCalStyle(ev.layer);
                        const matched = resolveEventPatients(ev);
                        const icon = matched.map((p) => getSpeciesIcon(p)).join('');
                        const sp = matched[0] ? shortSpecies(matched[0].speciesName) : '';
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
                              background: matched.length > 0 ? '#f6fbf9' : st.bg,
                              color: '#1b1b1b',
                              borderLeft: `3px solid ${matched.length > 0 ? '#0b996f' : st.color}`,
                            }}
                            title={`${ev.title}${sp ? ` (${sp})` : ''}`}
                          >
                            {icon ? `${icon} ` : ''}
                            {ev.allDay ? '' : `${ev.startAt.slice(11, 16)} `}
                            <strong>{ev.title}</strong>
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
                            color: 'var(--vet-iris)',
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
              <div className="vet-gcal-agenda-wrap">
                <DataTable
                  rows={filteredEvents}
                  rowKey={(e) => e.id}
                  emptyText="Žádné události."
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
                      header: 'Pacient / Druh',
                      render: (e) => {
                        const matched = resolveEventPatients(e);
                        if (matched.length === 0) {
                          return <span style={{ color: 'var(--vet-text-subtle)' }}>—</span>;
                        }
                        return (
                          <div>
                            <div style={{ fontWeight: 600 }}>
                              {matched.map((p) => p.name).join(', ')}
                            </div>
                            <div style={{ fontSize: 13, color: 'var(--vet-text-muted)' }}>
                              {Array.from(new Set(matched.map((p) => shortSpecies(p.speciesName)))).join(', ')}
                            </div>
                          </div>
                        );
                      },
                    },
                    {
                      key: 'layer',
                      header: 'Kalendář',
                      render: (e) => (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <Badge tone={e.isPrivate ? 'warning' : 'info'}>
                            {getCalStyle(e.layer).name}
                          </Badge>
                          {e.includeInRoute && (
                            <span style={{ fontSize: 12, color: '#02835c', fontWeight: 600 }}>
                              V trase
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
          emptyText="Žádné žádosti o výjezd."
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
                      {pat ? ` — ${getSpeciesIcon(pat)} ${pat.name} (${shortSpecies(pat.speciesName)})` : ''}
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

      {(mode === 'routes' || (mode !== 'calendar' && subTab === 'route')) && (
        mode === 'routes' ? (
          <div
            className={`vet-route-fullbleed-shell ${sidebarOpen ? '' : 'vet-route-fullbleed-shell-collapsed'}`}
          >
            {sidebarOpen && (
              <aside className="vet-route-sidebar" aria-label="Nastavení trasy výjezdů">
                {/* Google Maps style instant address search */}
                <div className="vet-route-sidebar-section" style={{ gap: 8 }}>
                  <div className="vet-route-sidebar-label">Přidat zastávku podle adresy</div>
                  <AutocompleteInput
                    value={quickAddrQuery}
                    onChange={setQuickAddrQuery}
                    loadOptions={loadAddressAutocomplete}
                    placeholder={
                      addingQuickAddr ? 'Přidávám do trasy…' : 'Zadejte adresu nebo město…'
                    }
                    onSelect={(opt) => {
                      const meta = opt.meta as { lat?: number; lng?: number } | undefined;
                      if (meta?.lat != null && meta?.lng != null) {
                        void handleQuickAddAddressStop(opt.label, meta.lat, meta.lng);
                      }
                    }}
                  />
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={openRouteStopDrawer}
                    style={{ width: '100%' }}
                  >
                    <Plus size={15} /> Naplánovat výjezd / zastávku
                  </Button>
                </div>

                <div className="vet-route-sidebar-section">
                  <div className="vet-route-sidebar-label">Parametry trasy</div>
                  <DatePicker
                    value={routeDateFilter}
                    onChange={setRouteDateFilter}
                    placeholder="Filtrovat den…"
                  />
                  {routeDateFilter && (
                    <Button
                      size="sm"
                      variant="tertiary"
                      onClick={() => setRouteDateFilter('')}
                      style={{ alignSelf: 'flex-start' }}
                    >
                      Zobrazit všechny dny
                    </Button>
                  )}

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <label
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 4,
                        fontSize: 13,
                        color: 'var(--vet-text-muted)',
                      }}
                    >
                      <span style={{ fontWeight: 600, color: 'var(--vet-text)' }}>Odjezd</span>
                      <input
                        type="time"
                        value={departureTime}
                        onChange={(e) => setDepartureTime(e.target.value || '08:00')}
                        className="vet-input"
                        style={{ height: 38, padding: '4px 10px', fontSize: 14 }}
                      />
                    </label>
                    <label
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 4,
                        fontSize: 13,
                        color: 'var(--vet-text-muted)',
                      }}
                    >
                      <span style={{ fontWeight: 600, color: 'var(--vet-text)' }}>
                        Návštěva (min)
                      </span>
                      <input
                        type="number"
                        min={5}
                        max={240}
                        step={5}
                        value={defaultVisitMin}
                        onChange={(e) =>
                          setDefaultVisitMin(
                            Math.max(5, Math.min(240, Number(e.target.value) || 30))
                          )
                        }
                        className="vet-input"
                        style={{ height: 38, padding: '4px 10px', fontSize: 14, textAlign: 'right' }}
                      />
                    </label>
                  </div>

                  <Switch
                    checked={routeIncludePrivate}
                    onChange={setRouteIncludePrivate}
                    label="Včetně soukromých zastávek"
                  />

                  {waypoints.length > 0 && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => setWaypoints([])}
                      style={{ width: '100%' }}
                    >
                      Vymazat průjezdní body ({waypoints.length})
                    </Button>
                  )}
                </div>

                {/* Route summary */}
                <div
                  className="vet-route-sidebar-section"
                  style={{
                    paddingTop: 12,
                    borderTop: '1px solid var(--vet-border-subtle)',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <span className="vet-route-sidebar-label">Souhrn trasy</span>
                    {routeLoading ? (
                      <Badge tone="neutral">Počítám…</Badge>
                    ) : route ? (
                      <Badge tone="info">
                        {route.source === 'osrm-live' ? 'Silniční síť' : 'Offline odhad'}
                      </Badge>
                    ) : null}
                  </div>
                  {route && (
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '1fr 1fr',
                        gap: 8,
                        fontSize: 13.5,
                      }}
                    >
                      <div
                        style={{
                          padding: '8px 10px',
                          borderRadius: 10,
                          background: 'var(--vet-iris-tint)',
                          border: '1px solid var(--vet-border-subtle)',
                        }}
                      >
                        <div style={{ fontSize: 11.5, color: 'var(--vet-text-muted)' }}>Jízda</div>
                        <div className="tabular-nums" style={{ fontWeight: 600 }}>
                          {routeSchedule.totalDriveMin} min · {activeAltObj?.totalKm ?? route.totalKm} km
                        </div>
                      </div>
                      <div
                        style={{
                          padding: '8px 10px',
                          borderRadius: 10,
                          background: 'var(--vet-iris-tint)',
                          border: '1px solid var(--vet-border-subtle)',
                        }}
                      >
                        <div style={{ fontSize: 11.5, color: 'var(--vet-text-muted)' }}>Návštěvy</div>
                        <div className="tabular-nums" style={{ fontWeight: 600 }}>
                          {routeSchedule.totalVisitMin} min
                        </div>
                      </div>
                      <div
                        style={{
                          gridColumn: '1 / -1',
                          padding: '8px 10px',
                          borderRadius: 10,
                          background: 'var(--vet-iris-soft)',
                          color: 'var(--vet-iris)',
                          fontWeight: 600,
                          display: 'flex',
                          justifyContent: 'space-between',
                          gap: 8,
                        }}
                      >
                        <span>V terénu: {routeSchedule.totalFieldLabel}</span>
                        <span className="tabular-nums">Návrat {routeSchedule.endTime}</span>
                      </div>
                      {(activeAltObj?.trafficMinutes ?? route.trafficMinutes ?? 0) > 0 && (
                        <div style={{ gridColumn: '1 / -1' }}>
                          <Badge tone={route.trafficLevel === 'heavy' ? 'danger' : 'warning'}>
                            +{activeAltObj?.trafficMinutes ?? route.trafficMinutes} min provoz
                          </Badge>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Route alternatives */}
                {route?.alternatives && route.alternatives.length > 1 && (
                  <div
                    className="vet-route-sidebar-section"
                    style={{ paddingTop: 12, borderTop: '1px solid var(--vet-border-subtle)' }}
                  >
                    <div className="vet-route-sidebar-label">Varianty trasy</div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {route.alternatives.map((alt) => {
                        const active = alt.id === (activeAltObj?.id ?? 'alt_0');
                        return (
                          <button
                            key={alt.id}
                            type="button"
                            onClick={() => setSelectedAltId(alt.id)}
                            style={{
                              padding: '8px 12px',
                              borderRadius: 10,
                              border: `1.5px solid ${active ? 'var(--vet-iris)' : 'var(--vet-border)'}`,
                              background: active ? 'var(--vet-iris-soft)' : 'var(--vet-surface)',
                              color: active ? 'var(--vet-iris)' : 'var(--vet-text)',
                              fontFamily: 'inherit',
                              fontSize: 13,
                              fontWeight: active ? 600 : 500,
                              textAlign: 'left',
                              cursor: 'pointer',
                            }}
                          >
                            <div>{alt.label}</div>
                            <div style={{ fontSize: 12, opacity: 0.85 }}>
                              {alt.totalKm} km · {alt.totalMinutes} min (+{alt.trafficMinutes} min provoz)
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Planned stops list */}
                <div
                  className="vet-route-sidebar-section"
                  style={{
                    paddingTop: 12,
                    borderTop: '1px solid var(--vet-border-subtle)',
                    flex: 1,
                    minHeight: 0,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <span className="vet-route-sidebar-label">
                      Zastávky ({routeSchedule.rows.length})
                    </span>
                    {routeSchedule.rows.length > 0 && (
                      <Button
                        size="sm"
                        variant="tertiary"
                        onClick={() => setRouteTableDrawerOpen(true)}
                      >
                        Tabulka & výjezdné
                      </Button>
                    )}
                  </div>

                  {routeSchedule.rows.length === 0 ? (
                    <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)', lineHeight: 1.5 }}>
                      Žádné naplánované zastávky. Přidejte zastávku tlačítkem nahoře nebo kliknutím
                      na klienta v mapě.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {customStopOrder && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => setCustomStopOrder(null)}
                          style={{ width: '100%' }}
                        >
                          Obnovit optimální pořadí
                        </Button>
                      )}
                      {routeSchedule.rows.map((row) => {
                        const isFocused = focusedStopState?.stop.id === row.stop.id;
                        return (
                          <div
                            key={row.stop.id}
                            className={`vet-route-stop-card ${isFocused ? 'vet-route-stop-card-active' : ''}`}
                            role="button"
                            tabIndex={0}
                            onClick={() => {
                              setCopiedField(null);
                              setFocusedStopState({
                                stop: row.stop,
                                lat: row.stop.lat,
                                lng: row.stop.lng,
                                nonce: Date.now(),
                              });
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setCopiedField(null);
                                setFocusedStopState({
                                  stop: row.stop,
                                  lat: row.stop.lat,
                                  lng: row.stop.lng,
                                  nonce: Date.now(),
                                });
                              }
                            }}
                          >
                            <span
                              style={{
                                width: 24,
                                height: 24,
                                borderRadius: 999,
                                background: isFocused ? 'var(--vet-iris)' : 'var(--vet-iris-soft)',
                                color: isFocused ? '#ffffff' : 'var(--vet-iris)',
                                fontSize: 12,
                                fontWeight: 700,
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                flexShrink: 0,
                                marginTop: 1,
                              }}
                            >
                              {row.stop.order}
                            </span>
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <div
                                style={{
                                  fontSize: 14,
                                  fontWeight: 600,
                                  color: 'var(--vet-text)',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {row.stop.label}
                              </div>
                              <div
                                className="tabular-nums"
                                style={{ fontSize: 12.5, color: 'var(--vet-text-muted)', marginTop: 2 }}
                              >
                                {row.arrival}–{row.departure} · {row.stop.distanceKmFromPrev} km (
                                {row.stop.travelMinutesFromPrev} min)
                              </div>
                            </div>
                            <button
                              type="button"
                              aria-label={`Odebrat zastávku ${row.stop.label}`}
                              title="Odebrat z trasy"
                              onClick={async (e) => {
                                e.stopPropagation();
                                if (row.stop.clientId) {
                                  const cid = row.stop.clientId;
                                  setExtraClientIds((prev) => prev.filter((id) => id !== cid));
                                  setExcludedClientIds((prev) =>
                                    prev.includes(cid) ? prev : [...prev, cid]
                                  );
                                  setCustomStopOrder((prev) =>
                                    prev ? prev.filter((id) => id !== cid) : null
                                  );
                                } else {
                                  const evId = row.stop.id.replace(/^ev_/, '');
                                  try {
                                    await api.delete(`/api/v1/m02/events/${evId}`);
                                    await onRefreshCore();
                                  } catch {
                                    // ignore
                                  }
                                }
                              }}
                              style={{
                                width: 24,
                                height: 24,
                                borderRadius: 6,
                                border: 'none',
                                background: 'transparent',
                                color: 'var(--vet-text-muted)',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                cursor: 'pointer',
                                flexShrink: 0,
                              }}
                            >
                              <X size={14} />
                            </button>
                          </div>
                        );
                      })}
                      <a
                        href={buildGoogleMapsMultiStopUrl(
                          { lat: 49.7815, lng: 14.6869 },
                          routeSchedule.rows.map((r) => ({ lat: r.stop.lat, lng: r.stop.lng })),
                          true
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="vet-btn vet-btn-primary vet-btn-sm"
                        style={{ width: '100%', textDecoration: 'none', marginTop: 4 }}
                      >
                        <Navigation size={14} /> Navigovat trasu v Google Maps
                      </a>
                    </div>
                  )}
                </div>
              </aside>
            )}

            <div className="vet-route-map-stage">
              <button
                type="button"
                className="vet-route-sidebar-toggle"
                onClick={() => setSidebarOpen((v) => !v)}
                aria-label={sidebarOpen ? 'Skrýt panel trasy' : 'Zobrazit panel trasy'}
                title={sidebarOpen ? 'Skrýt panel trasy' : 'Zobrazit panel trasy'}
              >
                <PanelLeft size={17} />
              </button>

              <RouteMap
                fullHeight
                homeBase={{ lat: 49.7815, lng: 14.6869 }}
                route={route}
                selectedAltId={selectedAltId}
                onSelectAlternative={setSelectedAltId}
                clients={clients}
                patients={patients}
                waypoints={waypoints}
                onAddMapStop={(pt) => void handleAddMapPointStop(pt)}
                focusedStop={
                  focusedStopState
                    ? {
                        id: focusedStopState.stop.id,
                        lat: focusedStopState.lat,
                        lng: focusedStopState.lng,
                        nonce: focusedStopState.nonce,
                      }
                    : null
                }
                onAddWaypoint={(pt) => setWaypoints((prev) => [...prev, pt])}
                onMoveWaypoint={(idx, pt) =>
                  setWaypoints((prev) => prev.map((w, i) => (i === idx ? pt : w)))
                }
                onRemoveWaypoint={(idx) =>
                  setWaypoints((prev) => prev.filter((_, i) => i !== idx))
                }
                onAddClientStop={(cid) => {
                  setExcludedClientIds((prev) => prev.filter((id) => id !== cid));
                  setExtraClientIds((prev) => (prev.includes(cid) ? prev : [...prev, cid]));
                }}
                onRemoveClientStop={(cid) => {
                  setExtraClientIds((prev) => prev.filter((id) => id !== cid));
                  setExcludedClientIds((prev) => (prev.includes(cid) ? prev : [...prev, cid]));
                  setCustomStopOrder((prev) => (prev ? prev.filter((id) => id !== cid) : null));
                }}
              />

              {focusedStopState && (() => {
                const fs = focusedStopState.stop;
                const cli = fs.clientId ? clientMap.get(fs.clientId) : undefined;
                const addressText =
                  fs.address ||
                  (cli
                    ? [
                        cli.fieldAddress?.street ?? cli.billingAddress.street,
                        cli.fieldAddress?.city ?? cli.billingAddress.city,
                      ]
                        .filter(Boolean)
                        .join(', ')
                    : '') ||
                  `${focusedStopState.lat.toFixed(5)}, ${focusedStopState.lng.toFixed(5)}`;
                const gpsText = `${focusedStopState.lat.toFixed(5)}, ${focusedStopState.lng.toFixed(5)}`;
                return (
                  <div
                    role="region"
                    aria-label={`Navigace na zastávku ${fs.label}`}
                    className="vet-route-focus-overlay"
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0, flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <Navigation size={16} color="var(--vet-iris)" />
                        <strong style={{ fontSize: 15, color: 'var(--vet-text)' }}>
                          {fs.order}. {fs.label}
                        </strong>
                        <Badge tone="info">
                          {fs.distanceKmFromPrev} km · {fs.travelMinutesFromPrev} min jízdy
                        </Badge>
                      </div>
                      <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>
                        {addressText} · <span className="tabular-nums">GPS: {gpsText}</span>
                      </div>
                      {cli?.arrivalNote && (
                        <div
                          style={{
                            marginTop: 4,
                            padding: '6px 10px',
                            borderRadius: 8,
                            background: '#fffbeb',
                            border: '1px solid #fde68a',
                            fontSize: 13,
                            color: '#78350f',
                          }}
                        >
                          <strong>Příjezd a brána:</strong> {applyCzechTypography(cli.arrivalNote)}
                        </div>
                      )}
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => void handleCopyText('address', addressText)}
                        >
                          <Copy size={14} />{' '}
                          {copiedField === 'address' ? 'Zkopírováno' : 'Kopírovat adresu'}
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => void handleCopyText('gps', gpsText)}
                        >
                          <MapPin size={14} />{' '}
                          {copiedField === 'gps' ? 'Zkopírováno' : 'Kopírovat GPS'}
                        </Button>
                        <a
                          href={`https://mapy.cz/zakladni?x=${focusedStopState.lng}&y=${focusedStopState.lat}&z=15`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="vet-btn vet-btn-tertiary vet-btn-sm"
                          style={{ textDecoration: 'none' }}
                        >
                          Mapy.cz <ExternalLink size={12} />
                        </a>
                        <a
                          href={`https://waze.com/ul?ll=${focusedStopState.lat},${focusedStopState.lng}&navigate=yes`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="vet-btn vet-btn-tertiary vet-btn-sm"
                          style={{ textDecoration: 'none' }}
                        >
                          Waze <ExternalLink size={12} />
                        </a>
                        <a
                          href={`https://www.google.com/maps/dir/?api=1&destination=${focusedStopState.lat},${focusedStopState.lng}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="vet-btn vet-btn-tertiary vet-btn-sm"
                          style={{ textDecoration: 'none' }}
                        >
                          Google Maps <ExternalLink size={12} />
                        </a>
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label="Zavřít panel navigace"
                      onClick={() => setFocusedStopState(null)}
                      style={{
                        width: 28,
                        height: 28,
                        borderRadius: 8,
                        border: '1px solid var(--vet-border)',
                        background: '#ffffff',
                        color: 'var(--vet-text-muted)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                        flexShrink: 0,
                      }}
                    >
                      <X size={14} />
                    </button>
                  </div>
                );
              })()}
            </div>

            <SlideoutDrawer
              open={routeTableDrawerOpen}
              onClose={() => setRouteTableDrawerOpen(false)}
              title={`Pořadí zastávek a výjezdné (${routeSchedule.rows.length})`}
              width={880}
            >
              {route && routeSchedule.rows.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                    {customStopOrder ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => setCustomStopOrder(null)}
                      >
                        Obnovit optimální pořadí
                      </Button>
                    ) : (
                      <span style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>
                        Pořadí lze přetahovat myší.
                      </span>
                    )}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                      <div
                        role="group"
                        aria-label="Režim výjezdného v tabulce trasy"
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          padding: 4,
                          borderRadius: 12,
                          border: '1px solid var(--vet-border)',
                          background: 'var(--vet-surface)',
                        }}
                      >
                        {(
                          [
                            ['base100', '100 % ze základny'],
                            ['custom', 'Vlastní podíl'],
                          ] as const
                        ).map(([feeKey, feeLabel]) => {
                          const active = travelFeeMode === feeKey;
                          return (
                            <button
                              key={feeKey}
                              type="button"
                              onClick={() => setTravelFeeMode(feeKey)}
                              aria-pressed={active}
                              style={{
                                padding: '6px 12px',
                                borderRadius: 8,
                                border: 'none',
                                background: active ? 'var(--vet-iris-soft)' : 'transparent',
                                color: active ? 'var(--vet-iris)' : 'var(--vet-text)',
                                fontFamily: 'inherit',
                                fontSize: 13.5,
                                fontWeight: active ? 600 : 500,
                                cursor: 'pointer',
                              }}
                            >
                              {feeLabel}
                            </button>
                          );
                        })}
                      </div>
                      <div
                        role="group"
                        aria-label="Zobrazení druhu pacientů v tabulce trasy"
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          padding: 4,
                          borderRadius: 12,
                          border: '1px solid var(--vet-border)',
                          background: 'var(--vet-surface)',
                        }}
                      >
                        {(
                          [
                            ['names', 'Názvy druhů'],
                            ['icons', 'Ikony'],
                          ] as const
                        ).map(([modeKey, modeLabel]) => {
                          const active = speciesDisplayMode === modeKey;
                          return (
                            <button
                              key={modeKey}
                              type="button"
                              onClick={() => setSpeciesDisplayMode(modeKey)}
                              aria-pressed={active}
                              style={{
                                padding: '6px 12px',
                                borderRadius: 8,
                                border: 'none',
                                background: active ? 'var(--vet-iris-soft)' : 'transparent',
                                color: active ? 'var(--vet-iris)' : 'var(--vet-text)',
                                fontFamily: 'inherit',
                                fontSize: 13.5,
                                fontWeight: active ? 600 : 500,
                                cursor: 'pointer',
                              }}
                            >
                              {modeLabel}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                  <RouteStopTable
                    rows={routeSchedule.rows}
                    returnLeg={routeSchedule.returnLeg}
                    speciesDisplayMode={speciesDisplayMode}
                    travelFeeMode={travelFeeMode}
                    stopFeeShares={stopFeeShares}
                    getVisitedPatients={getVisitedPatientsForStop}
                    getSpeciesIcon={getSpeciesIcon}
                    shortSpecies={shortSpecies}
                    clientMap={clientMap}
                    onChangeDuration={(stopId, minutes) =>
                      setStopDurationOverrides((prev) => ({ ...prev, [stopId]: minutes }))
                    }
                    onChangeFeeShare={(stopId, percent) =>
                      setStopFeeShares((prev) => ({ ...prev, [stopId]: percent }))
                    }
                    onReorderStops={(orderedIds) => setCustomStopOrder(orderedIds)}
                    onRemoveClient={(cid) => {
                      setExtraClientIds((prev) => prev.filter((id) => id !== cid));
                      setExcludedClientIds((prev) => (prev.includes(cid) ? prev : [...prev, cid]));
                      setCustomStopOrder((prev) => (prev ? prev.filter((id) => id !== cid) : null));
                    }}
                    onFocusStop={(stop) => {
                      setRouteTableDrawerOpen(false);
                      setCopiedField(null);
                      setFocusedStopState({
                        stop,
                        lat: stop.lat,
                        lng: stop.lng,
                        nonce: Date.now(),
                      });
                    }}
                    onInspectClient={(c, stop) => setInspectClientState({ client: c, stop })}
                    onOpenClient={onOpenClient}
                  />
                </div>
              )}
            </SlideoutDrawer>
          </div>
        ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <Card>
            {/* Top concise toolbar + auto-calculated alternatives & traffic */}
            <div
              style={{
                display: 'flex',
                gap: 16,
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 16,
              }}
            >
              <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center' }}>
                <Switch
                  checked={routeIncludePrivate}
                  onChange={setRouteIncludePrivate}
                  label="Včetně soukromých zastávek"
                />
                <div style={{ width: 196 }}>
                  <DatePicker
                    value={routeDateFilter}
                    onChange={setRouteDateFilter}
                    placeholder="Filtrovat den…"
                  />
                </div>
                {routeDateFilter && (
                  <Button size="sm" variant="tertiary" onClick={() => setRouteDateFilter('')}>
                    Všechny dny
                  </Button>
                )}
                {waypoints.length > 0 && (
                  <Button size="sm" variant="secondary" onClick={() => setWaypoints([])}>
                    Vymazat průjezdní body ({waypoints.length})
                  </Button>
                )}
                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                    fontSize: 14.5,
                    color: 'var(--vet-text)',
                  }}
                >
                  <span style={{ fontWeight: 600 }}>Odjezd</span>
                  <input
                    type="time"
                    value={departureTime}
                    onChange={(e) => setDepartureTime(e.target.value || '08:00')}
                    style={{
                      height: 36,
                      padding: '4px 10px',
                      borderRadius: 12,
                      border: '1px solid var(--vet-border)',
                      background: 'var(--vet-surface)',
                      color: 'var(--vet-text)',
                      fontFamily: 'inherit',
                      fontSize: 15,
                    }}
                  />
                </label>
                <label
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                    fontSize: 14.5,
                    color: 'var(--vet-text)',
                  }}
                >
                  <span style={{ fontWeight: 600 }}>Výchozí návštěva</span>
                  <input
                    type="number"
                    min={5}
                    max={240}
                    step={5}
                    value={defaultVisitMin}
                    onChange={(e) =>
                      setDefaultVisitMin(Math.max(5, Math.min(240, Number(e.target.value) || 30)))
                    }
                    style={{
                      width: 68,
                      height: 36,
                      padding: '4px 8px',
                      borderRadius: 12,
                      border: '1px solid var(--vet-border)',
                      background: 'var(--vet-surface)',
                      color: 'var(--vet-text)',
                      fontFamily: 'inherit',
                      fontSize: 15,
                      textAlign: 'right',
                    }}
                  />
                  <span style={{ color: 'var(--vet-text-muted)' }}>min</span>
                </label>
              </div>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                {routeLoading && <Badge tone="neutral">Počítám trasu…</Badge>}
                {route && (
                  <>
                    <Badge tone="info">
                      {route.source === 'osrm-live' ? 'Silniční síť' : 'Offline odhad'}
                    </Badge>
                    <Badge tone="neutral">
                      Jízda: {routeSchedule.totalDriveMin} min ({activeAltObj?.totalKm ?? route.totalKm} km)
                    </Badge>
                    <Badge tone="neutral">
                      Návštěvy: {routeSchedule.totalVisitMin} min
                    </Badge>
                    <Badge tone="success">
                      Celkem v terénu: {routeSchedule.totalFieldLabel} · návrat domů {routeSchedule.endTime}
                    </Badge>
                    {(activeAltObj?.trafficMinutes ?? route.trafficMinutes ?? 0) > 0 && (
                      <Badge tone={route.trafficLevel === 'heavy' ? 'danger' : 'warning'}>
                        +{activeAltObj?.trafficMinutes ?? route.trafficMinutes} min provoz
                      </Badge>
                    )}
                  </>
                )}
              </div>
            </div>

            {/* Route alternative selector pills */}
            {route?.alternatives && route.alternatives.length > 1 && (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
                {route.alternatives.map((alt) => {
                  const active = alt.id === (activeAltObj?.id ?? 'alt_0');
                  return (
                    <button
                      key={alt.id}
                      type="button"
                      onClick={() => setSelectedAltId(alt.id)}
                      style={{
                        padding: '7px 14px',
                        borderRadius: 12,
                        border: `1.5px solid ${active ? 'var(--vet-iris)' : 'var(--vet-border)'}`,
                        background: active ? 'var(--vet-iris-soft)' : 'var(--vet-surface)',
                        color: active ? 'var(--vet-iris)' : 'var(--vet-text)',
                        fontFamily: 'inherit',
                        fontSize: 13.5,
                        fontWeight: active ? 600 : 500,
                        cursor: 'pointer',
                      }}
                    >
                      {alt.label}: {alt.totalKm} km · {alt.totalMinutes} min (+{alt.trafficMinutes} min provoz)
                    </button>
                  );
                })}
              </div>
            )}

            {focusedStopState && (() => {
              const fs = focusedStopState.stop;
              const cli = fs.clientId ? clientMap.get(fs.clientId) : undefined;
              const addressText =
                fs.address ||
                (cli
                  ? [
                      cli.fieldAddress?.street ?? cli.billingAddress.street,
                      cli.fieldAddress?.city ?? cli.billingAddress.city,
                    ]
                      .filter(Boolean)
                      .join(', ')
                  : '') ||
                `${focusedStopState.lat.toFixed(5)}, ${focusedStopState.lng.toFixed(5)}`;
              const gpsText = `${focusedStopState.lat.toFixed(5)}, ${focusedStopState.lng.toFixed(5)}`;
              return (
                <div
                  role="region"
                  aria-label={`Navigace na zastávku ${fs.label}`}
                  style={{
                    marginBottom: 14,
                    padding: '12px 16px',
                    borderRadius: 14,
                    border: '1.5px solid #dbd9f7',
                    background: 'var(--vet-iris-tint)',
                    display: 'flex',
                    alignItems: 'flex-start',
                    justifyContent: 'space-between',
                    gap: 14,
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <Navigation size={16} color="var(--vet-iris)" />
                      <strong style={{ fontSize: 15.5, color: '#1b1b1b' }}>
                        {fs.order}. {fs.label}
                      </strong>
                      <Badge tone="info">
                        {fs.distanceKmFromPrev} km · {fs.travelMinutesFromPrev} min jízdy
                      </Badge>
                    </div>
                    <div style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>
                      {addressText} · <span className="tabular-nums">GPS: {gpsText}</span>
                    </div>
                    {cli?.arrivalNote && (
                      <div
                        style={{
                          marginTop: 4,
                          padding: '6px 10px',
                          borderRadius: 8,
                          background: '#fffbeb',
                          border: '1px solid #fde68a',
                          fontSize: 13.5,
                          color: '#78350f',
                        }}
                      >
                        <strong>Příjezd a brána:</strong> {applyCzechTypography(cli.arrivalNote)}
                      </div>
                    )}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void handleCopyText('address', addressText)}
                      >
                        <Copy size={14} />{' '}
                        {copiedField === 'address' ? 'Adresa zkopírována' : 'Kopírovat adresu'}
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => void handleCopyText('gps', gpsText)}
                      >
                        <MapPin size={14} />{' '}
                        {copiedField === 'gps' ? 'GPS zkopírováno' : 'Kopírovat GPS'}
                      </Button>
                      <a
                        href={`https://mapy.cz/zakladni?x=${focusedStopState.lng}&y=${focusedStopState.lat}&z=15`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="vet-btn vet-btn-tertiary vet-btn-sm"
                        style={{ textDecoration: 'none' }}
                      >
                        Mapy.cz <ExternalLink size={12} />
                      </a>
                      <a
                        href={`https://waze.com/ul?ll=${focusedStopState.lat},${focusedStopState.lng}&navigate=yes`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="vet-btn vet-btn-tertiary vet-btn-sm"
                        style={{ textDecoration: 'none' }}
                      >
                        Waze <ExternalLink size={12} />
                      </a>
                      <a
                        href={`https://www.google.com/maps/dir/?api=1&destination=${focusedStopState.lat},${focusedStopState.lng}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="vet-btn vet-btn-tertiary vet-btn-sm"
                        style={{ textDecoration: 'none' }}
                      >
                        Google Maps <ExternalLink size={12} />
                      </a>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="Zavřít panel navigace"
                    onClick={() => setFocusedStopState(null)}
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: 8,
                      border: '1px solid var(--vet-border)',
                      background: '#ffffff',
                      color: 'var(--vet-text-muted)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                      flexShrink: 0,
                    }}
                  >
                    <X size={14} />
                  </button>
                </div>
              );
            })()}

            <RouteMap
              homeBase={{ lat: 49.7815, lng: 14.6869 }}
              route={route}
              selectedAltId={selectedAltId}
              onSelectAlternative={setSelectedAltId}
              clients={clients}
              patients={patients}
              waypoints={waypoints}
              focusedStop={
                focusedStopState
                  ? {
                      id: focusedStopState.stop.id,
                      lat: focusedStopState.lat,
                      lng: focusedStopState.lng,
                      nonce: focusedStopState.nonce,
                    }
                  : null
              }
              onAddWaypoint={(pt) => setWaypoints((prev) => [...prev, pt])}
              onMoveWaypoint={(idx, pt) =>
                setWaypoints((prev) => prev.map((w, i) => (i === idx ? pt : w)))
              }
              onRemoveWaypoint={(idx) =>
                setWaypoints((prev) => prev.filter((_, i) => i !== idx))
              }
              onAddClientStop={(cid) => {
                setExcludedClientIds((prev) => prev.filter((id) => id !== cid));
                setExtraClientIds((prev) => (prev.includes(cid) ? prev : [...prev, cid]));
              }}
              onRemoveClientStop={(cid) => {
                setExtraClientIds((prev) => prev.filter((id) => id !== cid));
                setExcludedClientIds((prev) => (prev.includes(cid) ? prev : [...prev, cid]));
                setCustomStopOrder((prev) => (prev ? prev.filter((id) => id !== cid) : null));
              }}
            />

            {route && routeSchedule.rows.length > 0 && (
              <div style={{ marginTop: 20 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    flexWrap: 'wrap',
                    marginBottom: 12,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <div style={{ fontSize: 16, fontWeight: 600 }}>
                      Pořadí zastávek a časový rozvrh ({routeSchedule.rows.length})
                    </div>
                    {customStopOrder && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => setCustomStopOrder(null)}
                      >
                        Obnovit optimální pořadí
                      </Button>
                    )}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <div
                      role="group"
                      aria-label="Režim výjezdného v tabulce trasy"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        padding: 4,
                        borderRadius: 12,
                        border: '1px solid var(--vet-border)',
                        background: 'var(--vet-surface)',
                      }}
                    >
                      {(
                        [
                          ['base100', '100 % ze základny'],
                          ['custom', 'Vlastní podíl'],
                        ] as const
                      ).map(([feeKey, feeLabel]) => {
                        const active = travelFeeMode === feeKey;
                        return (
                          <button
                            key={feeKey}
                            type="button"
                            onClick={() => setTravelFeeMode(feeKey)}
                            aria-pressed={active}
                            style={{
                              padding: '6px 12px',
                              borderRadius: 8,
                              border: 'none',
                              background: active ? 'var(--vet-iris-soft)' : 'transparent',
                              color: active ? 'var(--vet-iris)' : 'var(--vet-text)',
                              fontFamily: 'inherit',
                              fontSize: 14,
                              fontWeight: active ? 600 : 500,
                              cursor: 'pointer',
                            }}
                          >
                            {feeLabel}
                          </button>
                        );
                      })}
                    </div>
                    <div
                      role="group"
                      aria-label="Zobrazení druhu pacientů v tabulce trasy"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        padding: 4,
                        borderRadius: 12,
                        border: '1px solid var(--vet-border)',
                        background: 'var(--vet-surface)',
                      }}
                    >
                      {(
                        [
                          ['names', 'Názvy druhů'],
                          ['icons', 'Ikony'],
                        ] as const
                      ).map(([modeKey, modeLabel]) => {
                        const active = speciesDisplayMode === modeKey;
                        return (
                          <button
                            key={modeKey}
                            type="button"
                            onClick={() => setSpeciesDisplayMode(modeKey)}
                            aria-pressed={active}
                            style={{
                              padding: '6px 12px',
                              borderRadius: 8,
                              border: 'none',
                              background: active ? 'var(--vet-iris-soft)' : 'transparent',
                              color: active ? 'var(--vet-iris)' : 'var(--vet-text)',
                              fontFamily: 'inherit',
                              fontSize: 14,
                              fontWeight: active ? 600 : 500,
                              cursor: 'pointer',
                            }}
                          >
                            {modeLabel}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
                <RouteStopTable
                  rows={routeSchedule.rows}
                  returnLeg={routeSchedule.returnLeg}
                  speciesDisplayMode={speciesDisplayMode}
                  travelFeeMode={travelFeeMode}
                  stopFeeShares={stopFeeShares}
                  getVisitedPatients={getVisitedPatientsForStop}
                  getSpeciesIcon={getSpeciesIcon}
                  shortSpecies={shortSpecies}
                  clientMap={clientMap}
                  onChangeDuration={(stopId, minutes) =>
                    setStopDurationOverrides((prev) => ({ ...prev, [stopId]: minutes }))
                  }
                  onChangeFeeShare={(stopId, percent) =>
                    setStopFeeShares((prev) => ({ ...prev, [stopId]: percent }))
                  }
                  onReorderStops={(orderedIds) => setCustomStopOrder(orderedIds)}
                  onRemoveClient={(cid) => {
                    setExtraClientIds((prev) => prev.filter((id) => id !== cid));
                    setExcludedClientIds((prev) => (prev.includes(cid) ? prev : [...prev, cid]));
                    setCustomStopOrder((prev) => (prev ? prev.filter((id) => id !== cid) : null));
                  }}
                  onFocusStop={(stop) => {
                    setCopiedField(null);
                    setFocusedStopState({
                      stop,
                      lat: stop.lat,
                      lng: stop.lng,
                      nonce: Date.now(),
                    });
                  }}
                  onInspectClient={(c, stop) => setInspectClientState({ client: c, stop })}
                  onOpenClient={onOpenClient}
                />
              </div>
            )}
          </Card>
        </div>
        )
      )}

      {subTab === 'google' && (
        <div style={{ display: 'grid', gap: 24, maxWidth: 920 }}>
          <Card title="Živé odběrové kanály (Google Calendar / .ics URL)">
            {syncConfig && feedBasePath ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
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
                    <div style={{ fontWeight: 600 }}>Kompletní kalendář praxe</div>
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
                      Sdílený týmový kanál (soukromé události jako „Obsazeno“)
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
                  <div style={{ fontWeight: 600 }}>Samostatný kanál konkrétního pacienta</div>
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                    <div style={{ flex: 1, minWidth: 260 }}>
                      <Select
                        searchable
                        clearable
                        searchPlaceholder="Hledat pacienta…"
                        value={syncPatientSelectId}
                        onChange={(e) => setSyncPatientSelectId(e.target.value)}
                      >
                        <option value="">Vyberte pacienta…</option>
                        {patients.map((p) => (
                          <option
                            key={p.id}
                            value={p.id}
                            data-right={shortSpecies(p.speciesName)}
                          >
                            {p.name} ({p.uid})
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
                          {copiedFeedKey === 'pet' ? 'Zkopírováno' : 'Kopírovat Webcal'}
                        </Button>
                        <Button size="sm" onClick={() => handleDownloadIcs(syncPatientSelectId)}>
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

          <Card title="Import z Google Kalendáře / souboru .ics">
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
                    onChange={(e) => setIcsImportLayer(e.target.value)}
                  >
                    {calendars.map((c) => (
                      <option key={c.id} value={c.id}>
                        Kalendář: {c.name}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              <Field label="Obsah .ics">
                <Textarea
                  value={icsImportText}
                  onChange={(e) => setIcsImportText(e.target.value)}
                  placeholder="BEGIN:VCALENDAR..."
                />
              </Field>
              <div>
                <Button type="submit" disabled={saving || !icsImportText.trim()}>
                  <Upload size={15} /> Importovat události
                </Button>
              </div>
            </form>
          </Card>

          {syncConfig && (
            <Card title="Obousměrná synchronizace Google Calendar API v3">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 560 }}>
                <Switch
                  checked={syncConfig.enabled}
                  onChange={(val) => setSyncConfig((p) => (p ? { ...p, enabled: val } : p))}
                  label="Aktivovat přípravu na automatickou synchronizaci s Google Kalendářem"
                />
                <Field label="ID kalendáře v Google">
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
                    <option value="two_way">Obousměrná (Vetivo ↔ Google Calendar)</option>
                    <option value="export_only">Pouze z Vetivo do Google</option>
                    <option value="import_only">Pouze z Google do Vetivo</option>
                  </Select>
                </Field>
                <Switch
                  checked={syncConfig.maskPrivateAsBusy}
                  onChange={(val) =>
                    setSyncConfig((p) => (p ? { ...p, maskPrivateAsBusy: val } : p))
                  }
                  label="Skrýt detaily soukromých událostí v týmovém exportu („Obsazeno“)"
                />
                <Field label="Google OAuth Client ID (volitelné)">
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
        <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
          <Card
            title="Obvyklá provozní doba praxe"
            subtitle="Zadaná nedostupnost konkrétního dne nebo rozsahu dat má vždy přednost před provozní dobou."
            action={
              <Button onClick={handleSaveBusinessHours} disabled={saving}>
                Uložit provozní dobu
              </Button>
            }
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {businessHours.map((bh) => (
                <div
                  key={bh.dayOfWeek}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '140px 140px 1fr',
                    gap: 16,
                    alignItems: 'center',
                    padding: '8px 0',
                    borderBottom: '1px solid var(--vet-border-subtle)',
                  }}
                >
                  <strong>{DOW_FULL[bh.dayOfWeek]}</strong>
                  <Switch
                    checked={bh.isOpen}
                    onChange={(open) =>
                      setBusinessHours((prev) =>
                        prev.map((row) =>
                          row.dayOfWeek === bh.dayOfWeek ? { ...row, isOpen: open } : row
                        )
                      )
                    }
                    label={bh.isOpen ? 'Otevřeno' : 'Zavřeno'}
                  />
                  {bh.isOpen ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, maxWidth: 280 }}>
                      <Input
                        type="time"
                        value={bh.startTime}
                        onChange={(e) =>
                          setBusinessHours((prev) =>
                            prev.map((row) =>
                              row.dayOfWeek === bh.dayOfWeek
                                ? { ...row, startTime: e.target.value }
                                : row
                            )
                          )
                        }
                      />
                      <span>–</span>
                      <Input
                        type="time"
                        value={bh.endTime}
                        onChange={(e) =>
                          setBusinessHours((prev) =>
                            prev.map((row) =>
                              row.dayOfWeek === bh.dayOfWeek
                                ? { ...row, endTime: e.target.value }
                                : row
                            )
                          )
                        }
                      />
                    </div>
                  ) : (
                    <span style={{ color: 'var(--vet-text-muted)', fontSize: 14 }}>Zavřeno</span>
                  )}
                </div>
              ))}
            </div>
          </Card>

          <Card
            title="Nedostupnost podle data nebo rozsahu"
            action={
              <Button onClick={() => setBlockDrawerOpen(true)}>
                <Plus size={16} /> Přidat nedostupnost
              </Button>
            }
          >
            <DataTable
              rows={unavailable}
              rowKey={(u) => u.id}
              emptyText="Žádná naplánovaná nedostupnost."
              columns={[
                {
                  key: 'from',
                  header: 'Od data',
                  numeric: true,
                  render: (u) => formatDateCz(u.startDate),
                },
                {
                  key: 'to',
                  header: 'Do data',
                  numeric: true,
                  render: (u) => formatDateCz(u.endDate),
                },
                { key: 'reason', header: 'Důvod', render: (u) => u.reason },
                {
                  key: 'del',
                  header: 'Akce',
                  render: (u) => (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => handleDeleteUnavailable(u.id)}
                    >
                      <Trash2 size={14} /> Odebrat
                    </Button>
                  ),
                },
              ]}
            />
          </Card>
        </div>
      )}

      {/* Drawer: Create Custom Calendar */}
      <SlideoutDrawer
        open={calCreateOpen}
        title="Nový kalendář"
        width={420}
        onClose={() => setCalCreateOpen(false)}
        footer={
          <>
            <Button variant="tertiary" onClick={() => setCalCreateOpen(false)}>
              Zrušit
            </Button>
            <Button type="submit" form="m02-create-cal-form" disabled={saving || !newCalName.trim()}>
              Vytvořit kalendář
            </Button>
          </>
        }
      >
        <form
          id="m02-create-cal-form"
          onSubmit={handleCreateCustomCalendar}
          style={{ display: 'flex', flexDirection: 'column', gap: 18 }}
        >
          <Field label="Název kalendáře" required>
            <Input
              value={newCalName}
              onChange={(e) => setNewCalName(e.target.value)}
              placeholder="Např. Chirurgie, RTG, Očkování koní"
              required
            />
          </Field>
          <Field label="Barva kalendáře">
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              {CALENDAR_COLOR_PALETTE.map((pal, i) => (
                <button
                  key={pal.color}
                  type="button"
                  onClick={() => setNewCalColorIdx(i)}
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: 999,
                    background: pal.color,
                    border: newCalColorIdx === i ? '3px solid #1b1b1b' : '2px solid #ffffff',
                    cursor: 'pointer',
                  }}
                />
              ))}
            </div>
          </Field>
        </form>
      </SlideoutDrawer>

      {/* Drawer: Calendar Settings & Share */}
      <SlideoutDrawer
        open={Boolean(calSettingsTarget)}
        title={`Nastavení a sdílení: ${calSettingsTarget?.name ?? ''}`}
        width={460}
        onClose={() => setCalSettingsTarget(null)}
        footer={
          <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%' }}>
            <div>
              {calSettingsTarget && !calSettingsTarget.isSystem && (
                <Button variant="danger" onClick={handleDeleteCustomCalendar} disabled={saving}>
                  <Trash2 size={14} /> Smazat kalendář
                </Button>
              )}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <Button variant="tertiary" onClick={() => setCalSettingsTarget(null)}>
                Zrušit
              </Button>
              <Button type="submit" form="m02-edit-cal-form" disabled={saving}>
                Uložit
              </Button>
            </div>
          </div>
        }
      >
        {calSettingsTarget && (
          <form
            id="m02-edit-cal-form"
            onSubmit={handleSaveCalendarSettings}
            style={{ display: 'flex', flexDirection: 'column', gap: 18 }}
          >
            <Field label="Název kalendáře" required>
              <Input
                value={editCalName}
                onChange={(e) => setEditCalName(e.target.value)}
                required
              />
            </Field>
            <Field label="Barva">
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                {CALENDAR_COLOR_PALETTE.map((pal) => (
                  <button
                    key={pal.color}
                    type="button"
                    onClick={() => {
                      setEditCalColor(pal.color);
                      setEditCalBg(pal.bg);
                    }}
                    style={{
                      width: 30,
                      height: 30,
                      borderRadius: 999,
                      background: pal.color,
                      border: editCalColor === pal.color ? '3px solid #1b1b1b' : '2px solid #ffffff',
                      cursor: 'pointer',
                    }}
                  />
                ))}
              </div>
            </Field>
            <Switch
              checked={editCalHidden}
              onChange={setEditCalHidden}
              label="Skrýt kalendář z postranního seznamu"
            />
            {feedBasePath && (
              <div
                style={{
                  padding: 12,
                  borderRadius: 12,
                  border: '1px solid var(--vet-border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ fontWeight: 600, fontSize: 13.5 }}>Sdílení přes Google / Webcal URL</div>
                <code style={{ fontSize: 12, color: 'var(--vet-text-muted)', wordBreak: 'break-all' }}>
                  {`${apiOrigin}${feedBasePath}?layer=${encodeURIComponent(calSettingsTarget.id)}`}
                </code>
                <div style={{ display: 'flex', gap: 8 }}>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      copyFeedUrl(
                        `cal_${calSettingsTarget.id}`,
                        `${apiOrigin}${feedBasePath}?layer=${encodeURIComponent(calSettingsTarget.id)}`
                      )
                    }
                  >
                    <Copy size={13} />{' '}
                    {copiedFeedKey === `cal_${calSettingsTarget.id}` ? 'Zkopírováno' : 'Kopírovat URL'}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => handleDownloadIcs(undefined, calSettingsTarget.id)}
                  >
                    <Download size={13} /> Export .ics
                  </Button>
                </div>
              </div>
            )}
          </form>
        )}
      </SlideoutDrawer>

      {/* Drawer: Animal Calendar Settings & Share */}
      <SlideoutDrawer
        open={Boolean(animalShareTarget)}
        title={`Kalendář pacienta: ${animalShareTarget?.name ?? ''}`}
        width={440}
        onClose={() => setAnimalShareTarget(null)}
        footer={
          <Button variant="tertiary" onClick={() => setAnimalShareTarget(null)}>
            Zavřít
          </Button>
        }
      >
        {animalShareTarget && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ fontSize: 15 }}>
              <strong>
                {getSpeciesIcon(animalShareTarget)} {animalShareTarget.name}
              </strong>{' '}
              ({animalShareTarget.uid}) · {animalShareTarget.speciesName}
            </div>
            {feedBasePath && (
              <div
                style={{
                  padding: 12,
                  borderRadius: 12,
                  border: '1px solid var(--vet-border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ fontWeight: 600, fontSize: 13.5 }}>Živý odběr pro majitele / Google</div>
                <code style={{ fontSize: 12, color: 'var(--vet-text-muted)', wordBreak: 'break-all' }}>
                  {`${apiOrigin}${feedBasePath}?patientId=${encodeURIComponent(animalShareTarget.id)}`}
                </code>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      copyFeedUrl(
                        `pet_${animalShareTarget.id}`,
                        `${apiOrigin}${feedBasePath}?patientId=${encodeURIComponent(animalShareTarget.id)}`
                      )
                    }
                  >
                    <Copy size={13} />{' '}
                    {copiedFeedKey === `pet_${animalShareTarget.id}` ? 'Zkopírováno' : 'Kopírovat URL'}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => handleDownloadIcs(animalShareTarget.id)}
                  >
                    <Download size={13} /> Stáhnout .ics
                  </Button>
                </div>
              </div>
            )}
            {onOpenPatient && (
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  const target = animalShareTarget;
                  setAnimalShareTarget(null);
                  onOpenPatient(target);
                }}
              >
                <ExternalLink size={15} /> Otevřít profil pacienta
              </Button>
            )}
          </div>
        )}
      </SlideoutDrawer>

      {/* SlideoutDrawer: Create / Edit Calendar Event */}
      <SlideoutDrawer
        open={eventDrawerOpen}
        title={editingEventId ? 'Upravit událost' : 'Nová událost'}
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
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {(
                [
                  { id: 'field_visit', label: 'Výjezd', icon: <Car size={15} /> },
                  { id: 'clinic', label: 'Ordinace', icon: <Stethoscope size={15} /> },
                  { id: 'private', label: 'Soukromé', icon: <Lock size={15} /> },
                  { id: 'task', label: 'Úkol', icon: <ListTodo size={15} /> },
                  { id: 'reminder', label: 'Připomínka', icon: <Bell size={15} /> },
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
                      } else if (k.id === 'task' || k.id === 'reminder') {
                        setEvLayer('tasks');
                      } else if (evLayer === 'personal' || evLayer === 'tasks') {
                        setEvLayer('vet_work');
                      }
                    }}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '8px 14px',
                      borderRadius: 12,
                      border: `1.5px solid ${active ? 'var(--vet-iris)' : 'var(--vet-border)'}`,
                      background: active ? 'var(--vet-iris-soft)' : 'var(--vet-surface)',
                      color: active ? 'var(--vet-iris)' : 'var(--vet-text)',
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
                evKind === 'private' ? 'Např. Servis auta' : 'Např. Vakcinace nebo vyšetření'
              }
              required
            />
          </Field>

          <Field label="Kalendář">
            <Select value={evLayer} onChange={(e) => setEvLayer(e.target.value)}>
              {calendars.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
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
              <Field label="Klient">
                <Select
                  searchable
                  clearable
                  searchPlaceholder="Hledat klienta…"
                  value={evClientId}
                  onChange={(e) => setEvClientId(e.target.value)}
                >
                  <option value="">Bez vazby na klienta</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id} data-right={c.billingAddress.city}>
                      {c.displayName}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field label="Pacient">
                <Select
                  searchable
                  clearable
                  searchPlaceholder="Hledat pacienta nebo druh…"
                  value={evPatientId}
                  onChange={(e) => setEvPatientId(e.target.value)}
                >
                  <option value="">Bez konkrétního pacienta</option>
                  {patients
                    .filter((p) => !evClientId || p.clientId === evClientId)
                    .map((p) => (
                      <option key={p.id} value={p.id} data-right={shortSpecies(p.speciesName)}>
                        {p.name} ({p.uid})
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
                    <ExternalLink size={14} /> Otevřít profil pacienta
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
                label="Započítat do výpočtu tras"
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
                    <Field label="GPS Šířka">
                      <Input
                        value={evGpsLat}
                        onChange={(e) => setEvGpsLat(e.target.value)}
                        placeholder="49.784"
                      />
                    </Field>
                    <Field label="GPS Délka">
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
            <Select value={evPriority} onChange={(e) => setEvPriority(e.target.value as any)}>
              <option value="normal">Běžná</option>
              <option value="today">Dnes</option>
              <option value="urgent">Akutní</option>
            </Select>
          </Field>

          {editingEventId && (
            <Switch
              checked={evCompleted}
              onChange={setEvCompleted}
              label="Označit jako splněno"
            />
          )}

          <Field label="Poznámka">
            <Textarea
              value={evDescription}
              onChange={(e) => setEvDescription(e.target.value)}
              placeholder="Doplňující poznámky…"
            />
          </Field>
        </form>
      </SlideoutDrawer>

      {/* SlideoutDrawer: Block Unavailable Dates (single day or range) */}
      <SlideoutDrawer
        open={blockDrawerOpen}
        title="Přidat nedostupnost"
        width={460}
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
          <Switch
            checked={blockRangeMode}
            onChange={setBlockRangeMode}
            label="Rozsah od – do více dnů"
          />
          <Field label={blockRangeMode ? 'Od data' : 'Datum'} required>
            <DatePicker
              value={blockStart}
              onChange={setBlockStart}
              required
              placeholder="Vyberte datum…"
            />
          </Field>
          {blockRangeMode && (
            <Field label="Do data">
              <DatePicker
                value={blockEnd}
                onChange={setBlockEnd}
                placeholder="Vyberte koncové datum…"
              />
            </Field>
          )}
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

      {/* SlideoutDrawer: Dedicated Route Stop Planner ("Naplánovat zastávku do trasy") */}
      <SlideoutDrawer
        open={routeStopDrawerOpen}
        title="Naplánovat zastávku do trasy"
        width={500}
        onClose={() => setRouteStopDrawerOpen(false)}
        footer={
          <>
            <Button
              type="button"
              variant="tertiary"
              onClick={() => setRouteStopDrawerOpen(false)}
              disabled={rsSaving}
            >
              Zrušit
            </Button>
            <Button type="submit" form="m02-route-stop-form" disabled={rsSaving}>
              {rsSaving ? 'Plánuji…' : 'Přidat do trasy'}
            </Button>
          </>
        }
      >
        <form
          id="m02-route-stop-form"
          onSubmit={(e) => void handleSaveRouteStop(e)}
          style={{ display: 'flex', flexDirection: 'column', gap: 18 }}
        >
          {rsError && (
            <div
              style={{
                padding: '10px 14px',
                borderRadius: 12,
                background: '#ffecee',
                color: '#b51d37',
                fontSize: 14,
                fontWeight: 500,
              }}
            >
              {rsError}
            </div>
          )}

          <div
            role="group"
            aria-label="Typ plánované zastávky"
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: 6,
              padding: 4,
              borderRadius: 12,
              background: '#f4f5f7',
              border: '1px solid var(--vet-border)',
            }}
          >
            {(
              [
                ['client', 'Výjezd ke klientovi'],
                ['private', 'Zastávka'],
              ] as const
            ).map(([k, label]) => {
              const active = rsKind === k;
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => {
                    setRsKind(k);
                    setRsError(null);
                  }}
                  style={{
                    padding: '8px 12px',
                    borderRadius: 9,
                    border: 'none',
                    background: active ? '#ffffff' : 'transparent',
                    color: active ? 'var(--vet-iris)' : 'var(--vet-text-muted)',
                    fontFamily: 'inherit',
                    fontSize: 14.5,
                    fontWeight: active ? 600 : 500,
                    boxShadow: active ? '0 1px 2px rgba(27,27,27,0.08)' : 'none',
                    cursor: 'pointer',
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {rsKind === 'client' ? (
            <>
              <Field label="Klient" required>
                <Select
                  searchable
                  clearable
                  searchPlaceholder="Hledat klienta nebo obec…"
                  value={rsClientId}
                  onChange={(e) => {
                    setRsClientId(e.target.value);
                    setRsPatientIds([]);
                    if (rsError) setRsError(null);
                  }}
                >
                  <option value="">Vyberte klienta…</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.displayName}
                      {c.billingAddress.city ? ` — ${c.billingAddress.city}` : ''}
                    </option>
                  ))}
                </Select>
              </Field>

              {rsClientId && (() => {
                const cliPatients = patients.filter((p) => p.clientId === rsClientId);
                if (cliPatients.length === 0) return null;
                return (
                  <Field label="Pacienti pro tento výjezd">
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {cliPatients.map((p) => {
                        const checked = rsPatientIds.includes(p.id);
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() =>
                              setRsPatientIds((prev) =>
                                prev.includes(p.id)
                                  ? prev.filter((id) => id !== p.id)
                                  : [...prev, p.id]
                              )
                            }
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 10,
                              padding: '9px 12px',
                              borderRadius: 10,
                              border: `1px solid ${checked ? 'var(--vet-iris)' : 'var(--vet-border)'}`,
                              background: checked ? 'var(--vet-iris-soft)' : '#ffffff',
                              textAlign: 'left',
                              fontFamily: 'inherit',
                              cursor: 'pointer',
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                              <SpeciesIcon patient={p} size={18} />
                              <div>
                                <div style={{ fontSize: 14.5, fontWeight: 600, color: '#1b1b1b' }}>
                                  {p.name}
                                </div>
                                <div style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>
                                  {shortSpecies(p.speciesName)} · {p.uid}
                                </div>
                              </div>
                            </div>
                            <span
                              style={{
                                width: 20,
                                height: 20,
                                borderRadius: 6,
                                border: checked ? '1px solid #6358de' : '1px solid #d1d5db',
                                background: checked ? 'var(--vet-iris)' : '#ffffff',
                                color: '#ffffff',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                              }}
                            >
                              {checked && <Check size={13} />}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </Field>
                );
              })()}

              <Field label="Účel / důvod výjezdu">
                <Input
                  value={rsReason}
                  onChange={(e) => setRsReason(e.target.value)}
                  placeholder="Např. Pravidelná kontrola, očkování, kolika…"
                />
              </Field>
            </>
          ) : (
            <>
              <Field label="Adresa nebo místo" required>
                <AutocompleteInput
                  value={rsAddress}
                  onChange={(val) => {
                    setRsAddress(val);
                    setRsLat('');
                    setRsLng('');
                  }}
                  loadOptions={loadAddressAutocomplete}
                  placeholder="Začněte psát ulici, obec nebo PSČ (např. Vlašim)…"
                  onSelect={(opt) => {
                    setRsAddress(opt.label);
                    const meta = opt.meta as { lat?: number; lng?: number } | undefined;
                    if (meta?.lat != null && meta?.lng != null) {
                      setRsLat(String(meta.lat));
                      setRsLng(String(meta.lng));
                    }
                  }}
                />
              </Field>

              <Field label="Poznámka (volitelné)">
                <Input
                  value={rsReason}
                  onChange={(e) => setRsReason(e.target.value)}
                  placeholder="Např. vyzvednutí vakcín, servis…"
                />
              </Field>
            </>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Field label="Datum">
              <DatePicker value={rsDate} onChange={setRsDate} />
            </Field>
            <Field label="Čas příjezdu">
              <Input
                type="time"
                value={rsTime}
                onChange={(e) => setRsTime(e.target.value || '09:00')}
              />
            </Field>
          </div>

          <Field label="Délka zastávky / návštěvy">
            <Select
              value={String(rsDuration)}
              onChange={(e) => setRsDuration(Number(e.target.value) || 30)}
            >
              {[15, 30, 45, 60, 75, 90, 120, 150, 180, 240].map((m) => (
                <option key={m} value={m}>
                  {m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`}
                </option>
              ))}
            </Select>
          </Field>
        </form>
      </SlideoutDrawer>

      {/* SlideoutDrawer: Client Summary Sidebar ("Souhrn klienta" without leaving route) */}
      <SlideoutDrawer
        open={Boolean(inspectClientState)}
        eyebrow="Klient"
        title={inspectClientState?.client.displayName ?? 'Souhrn klienta'}
        subtitle={
          inspectClientState
            ? `${formatClientType(inspectClientState.client.type)}${
                inspectClientState.client.billingAddress.city
                  ? ` · ${inspectClientState.client.billingAddress.city}`
                  : ''
              }`
            : undefined
        }
        width={480}
        onClose={() => setInspectClientState(null)}
        footer={
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              width: '100%',
              gap: 10,
            }}
          >
            <Button
              type="button"
              variant="tertiary"
              onClick={() => setInspectClientState(null)}
            >
              Zavřít
            </Button>
            {inspectClientState && onOpenClient && (
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  const target = inspectClientState.client;
                  setInspectClientState(null);
                  onOpenClient(target);
                }}
              >
                Otevřít celý profil →
              </Button>
            )}
          </div>
        }
      >
        {inspectClientState && (() => {
          const c = inspectClientState.client;
          const stopPatIds = new Set(inspectClientState.stop?.scheduledPatientIds ?? []);
          const cliPatients = patients.filter((p) => p.clientId === c.id);
          const cleanNotes = c.notes
            ? c.notes.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
            : '';

          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {c.phone && (
                  <a
                    href={`tel:${c.phone}`}
                    className="vet-btn vet-btn-secondary vet-btn-sm"
                    style={{ textDecoration: 'none' }}
                  >
                    <Phone size={14} /> {c.phone}
                  </a>
                )}
                {c.email && (
                  <a
                    href={`mailto:${c.email}`}
                    className="vet-btn vet-btn-secondary vet-btn-sm"
                    style={{ textDecoration: 'none' }}
                  >
                    <Mail size={14} /> {c.email}
                  </a>
                )}
              </div>

              <div className="vet-attr-list">
                <div className="vet-attr-row">
                  <span className="vet-attr-label">Adresa výjezdu / stáje</span>
                  <span className="vet-attr-value">
                    {[
                      c.fieldAddress?.street ?? c.billingAddress.street,
                      [
                        c.fieldAddress?.zip ?? c.billingAddress.zip,
                        c.fieldAddress?.city ?? c.billingAddress.city,
                      ]
                        .filter(Boolean)
                        .join(' '),
                    ]
                      .filter(Boolean)
                      .join(', ') || '—'}
                  </span>
                </div>
                {c.gpsLat !== undefined && c.gpsLng !== undefined && (
                  <div className="vet-attr-row">
                    <span className="vet-attr-label">GPS</span>
                    <span className="vet-attr-value tabular-nums">
                      {c.gpsLat.toFixed(5)}, {c.gpsLng.toFixed(5)}
                    </span>
                  </div>
                )}
              </div>

              {c.arrivalNote && (
                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: 10,
                    background: '#fffbeb',
                    border: '1px solid #fde68a',
                    fontSize: 14,
                    color: '#78350f',
                    lineHeight: 1.45,
                  }}
                >
                  <div
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      letterSpacing: '0.04em',
                      textTransform: 'uppercase',
                      marginBottom: 2,
                    }}
                  >
                    Příjezd a brána
                  </div>
                  {applyCzechTypography(c.arrivalNote)}
                </div>
              )}

              {c.contactPersons && c.contactPersons.length > 0 && (
                <div>
                  <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>
                    Kontaktní osoby ({c.contactPersons.length})
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {c.contactPersons.map((cp) => {
                      const cPhones = resolveContactPhones(cp);
                      const cEmails = resolveContactEmails(cp);
                      const cChannels = cp.channels ?? [];
                      const roleOrg = [cp.role, cp.organization].filter(Boolean).join(' · ');

                      return (
                        <div
                          key={cp.id}
                          style={{
                            padding: '8px 10px',
                            borderRadius: 10,
                            border: '1px solid var(--vet-border-subtle)',
                            background: '#fafafa',
                            fontSize: 13.5,
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 3,
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <strong>{[cp.titlePrefix, cp.fullName].filter(Boolean).join(' ')}</strong>
                            {roleOrg && <span style={{ color: 'var(--vet-text-muted)' }}>· {roleOrg}</span>}
                            {cp.isPrimary && <Badge tone="info">Hlavní</Badge>}
                          </div>
                          {cPhones.map((ph) => (
                            <div key={ph.id} style={{ fontSize: 13 }}>
                              <span style={{ color: 'var(--vet-text-muted)' }}>{ph.label}: </span>
                              <a
                                href={`tel:${ph.value}`}
                                style={{ color: 'var(--vet-iris)', textDecoration: 'none' }}
                              >
                                {ph.value}
                              </a>
                            </div>
                          ))}
                          {cEmails.map((em) => (
                            <div key={em.id} style={{ fontSize: 12.5 }}>
                              <span style={{ color: 'var(--vet-text-muted)' }}>{em.label}: </span>
                              <a
                                href={`mailto:${em.value}`}
                                style={{ color: 'var(--vet-iris)', textDecoration: 'none' }}
                              >
                                {em.value}
                              </a>
                            </div>
                          ))}
                          {cChannels.length > 0 && (
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 2 }}>
                              {cChannels.map((ch) => {
                                const href = formatContactChannelHref(ch);
                                const label = SOCIAL_PLATFORM_LABELS[ch.platform] ?? ch.platform;
                                return href ? (
                                  <a
                                    key={ch.id}
                                    href={href}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    style={{
                                      padding: '2px 8px',
                                      borderRadius: 999,
                                      background: 'var(--vet-iris-soft)',
                                      color: 'var(--vet-iris)',
                                      fontSize: 12,
                                      fontWeight: 600,
                                      textDecoration: 'none',
                                    }}
                                  >
                                    {label}: {ch.value}
                                  </a>
                                ) : (
                                  <span
                                    key={ch.id}
                                    style={{
                                      padding: '2px 8px',
                                      borderRadius: 999,
                                      background: '#f0f1f4',
                                      fontSize: 12,
                                    }}
                                  >
                                    {label}: {ch.value}
                                  </span>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>
                  Pacienti klienta ({cliPatients.length})
                </div>
                {cliPatients.length === 0 ? (
                  <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)' }}>
                    Žádní evidovaní pacienti.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {cliPatients.map((p) => {
                      const inStop = stopPatIds.has(p.id);
                      return (
                        <div
                          key={p.id}
                          style={{
                            padding: '10px 12px',
                            borderRadius: 10,
                            border: `1px solid ${inStop ? 'var(--vet-iris-border)' : 'var(--vet-border)'}`,
                            background: inStop ? 'var(--vet-iris-tint)' : '#ffffff',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 4,
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <SpeciesIcon patient={p} size={18} />
                              <strong style={{ fontSize: 14.5 }}>{p.name}</strong>
                            </div>
                            {inStop && <Badge tone="info">V této zastávce</Badge>}
                          </div>
                          <div style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>
                            {p.speciesName}
                            {p.breed ? ` · ${p.breed}` : ''} ·{' '}
                            <span className="tabular-nums">{p.uid}</span>
                          </div>
                          {p.clinicalAlerts.length > 0 && (
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                              {p.clinicalAlerts.map((a) => (
                                <Badge
                                  key={a.id}
                                  tone={a.severity === 'high' ? 'danger' : 'warning'}
                                >
                                  {a.label}: {a.detail}
                                </Badge>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {cleanNotes && (
                <div>
                  <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 6 }}>
                    Poznámka ke klientovi
                  </div>
                  <div
                    style={{
                      padding: '10px 12px',
                      borderRadius: 10,
                      border: '1px solid var(--vet-border-subtle)',
                      background: '#fafafa',
                      fontSize: 13.5,
                      color: 'var(--vet-text-muted)',
                      lineHeight: 1.45,
                    }}
                  >
                    {cleanNotes}
                  </div>
                </div>
              )}
            </div>
          );
        })()}
      </SlideoutDrawer>
    </div>
  );
};
