import type { CalendarEvent } from '@vet360/shared-domain';
import type {
  OptimizedRouteStop,
  RouteOptimizationResult,
  RouteStopInput,
} from './types.js';

export function haversineKm(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number }
): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * Nearest-neighbor route ordering with Haversine distance (offline-safe)
 * and automatic shared-stable fee splitting factor (1 / owners at same stable).
 */
export function optimizeRouteOffline(
  start: { lat: number; lng: number },
  rawStops: RouteStopInput[]
): RouteOptimizationResult {
  const remaining = [...rawStops];
  const ordered: RouteStopInput[] = [];
  let cursor = start;

  while (remaining.length > 0) {
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const d = haversineKm(cursor, remaining[i]);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
    const [picked] = remaining.splice(bestIdx, 1);
    ordered.push(picked);
    cursor = picked;
  }

  // Count how many stops share the same stable/location group
  const groupCounts = new Map<string, number>();
  for (const s of ordered) {
    const key = s.stableGroupKey ?? `${s.lat.toFixed(4)},${s.lng.toFixed(4)}`;
    groupCounts.set(key, (groupCounts.get(key) ?? 0) + 1);
  }

  let prev = start;
  let totalKm = 0;
  let totalMinutes = 0;

  const stops: OptimizedRouteStop[] = ordered.map((s, idx) => {
    // 1.25x road tortuosity factor over straight-line Haversine
    const km = Number((haversineKm(prev, s) * 1.25).toFixed(1));
    const mins = km < 0.2 ? 0 : Math.max(3, Math.round((km / 52) * 60));
    totalKm = Number((totalKm + km).toFixed(1));
    totalMinutes += mins;
    prev = s;

    const key = s.stableGroupKey ?? `${s.lat.toFixed(4)},${s.lng.toFixed(4)}`;
    const groupSize = groupCounts.get(key) ?? 1;

    return {
      ...s,
      order: idx + 1,
      distanceKmFromPrev: km,
      travelMinutesFromPrev: mins,
      sharedFeeFactor: Number((1 / groupSize).toFixed(2)),
    };
  });

  return { source: 'haversine-offline', totalKm, totalMinutes, stops };
}

export async function optimizeRouteWithOsrm(
  start: { lat: number; lng: number },
  rawStops: RouteStopInput[]
): Promise<RouteOptimizationResult> {
  if (rawStops.length === 0) {
    return { source: 'haversine-offline', totalKm: 0, totalMinutes: 0, stops: [] };
  }
  const offline = optimizeRouteOffline(start, rawStops);
  try {
    const coords = [start, ...offline.stops]
      .map((p) => `${p.lng},${p.lat}`)
      .join(';');
    const resp = await fetch(
      `https://router.project-osrm.org/route/v1/driving/${coords}?overview=false`,
      { signal: AbortSignal.timeout(3000) }
    );
    if (resp.ok) {
      const data = (await resp.json()) as {
        routes?: Array<{ distance: number; duration: number; legs?: Array<{ distance: number; duration: number }> }>;
      };
      const route = data.routes?.[0];
      if (route && route.legs) {
        const stops = offline.stops.map((s, idx) => {
          const leg = route.legs![idx];
          return {
            ...s,
            distanceKmFromPrev: leg ? Number((leg.distance / 1000).toFixed(1)) : s.distanceKmFromPrev,
            travelMinutesFromPrev: leg ? Math.round(leg.duration / 60) : s.travelMinutesFromPrev,
          };
        });
        return {
          source: 'osrm-live',
          totalKm: Number((route.distance / 1000).toFixed(1)),
          totalMinutes: Math.round(route.duration / 60),
          stops,
        };
      }
    }
  } catch {
    // Fallback to offline calculation
  }
  return offline;
}

export function buildIcsCalendar(
  events: CalendarEvent[],
  calendarName = 'Vet360',
  options?: { maskPrivateAsBusy?: boolean }
): string {
  const formatIcsDate = (iso: string) =>
    iso.replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const formatIcsDateOnly = (iso: string) => iso.slice(0, 10).replace(/-/g, '');
  const escapeIcsText = (s: string) =>
    s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/;/g, '\\;').replace(/,/g, '\\,');

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:-//Vet360//${calendarName}//CS`,
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    ...events.flatMap((e) => {
      const mask = Boolean(options?.maskPrivateAsBusy && (e.isPrivate || e.layer === 'personal'));
      const summary = mask ? 'Obsazeno (soukromé)' : e.title;
      const uid = e.externalUid || `${e.id}@vet360.cz`;
      return [
        'BEGIN:VEVENT',
        `UID:${uid}`,
        e.allDay
          ? `DTSTART;VALUE=DATE:${formatIcsDateOnly(e.startAt)}`
          : `DTSTART:${formatIcsDate(e.startAt)}`,
        e.allDay
          ? `DTEND;VALUE=DATE:${formatIcsDateOnly(e.endAt)}`
          : `DTEND:${formatIcsDate(e.endAt)}`,
        `SUMMARY:${escapeIcsText(summary)}`,
        ...(mask || !e.description ? [] : [`DESCRIPTION:${escapeIcsText(e.description)}`]),
        ...(mask || !e.address ? [] : [`LOCATION:${escapeIcsText(e.address)}`]),
        `CATEGORIES:${e.layer.toUpperCase()}`,
        'END:VEVENT',
      ];
    }),
    'END:VCALENDAR',
  ];
  return lines.join('\r\n');
}

export interface ParsedIcsEvent {
  externalUid: string;
  title: string;
  description?: string;
  address?: string;
  startAt: string;
  endAt: string;
  allDay: boolean;
}

function parseIcsTimestamp(raw: string): { iso: string; allDay: boolean } | null {
  const val = raw.trim();
  if (/^\d{8}$/.test(val)) {
    const y = val.slice(0, 4);
    const m = val.slice(4, 6);
    const d = val.slice(6, 8);
    return { iso: `${y}-${m}-${d}T00:00:00.000Z`, allDay: true };
  }
  const m = val.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z?)$/);
  if (!m) return null;
  const [, y, mo, d, hh, mm, ss = '00', z] = m;
  const iso = `${y}-${mo}-${d}T${hh}:${mm}:${ss}.000${z || 'Z'}`;
  return { iso, allDay: false };
}

function unescapeIcsText(s: string): string {
  return s.replace(/\\n/gi, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\');
}

export function parseIcsCalendar(icsText: string): ParsedIcsEvent[] {
  const unfolded = icsText.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '');
  const rawLines = unfolded.split(/\r?\n/);
  const events: ParsedIcsEvent[] = [];
  let inEvent = false;
  let props: Record<string, string> = {};

  for (const line of rawLines) {
    const trimmed = line.trim();
    if (trimmed === 'BEGIN:VEVENT') {
      inEvent = true;
      props = {};
      continue;
    }
    if (trimmed === 'END:VEVENT') {
      if (inEvent && props.SUMMARY && props.DTSTART) {
        const start = parseIcsTimestamp(props.DTSTART);
        if (start) {
          const end = props.DTEND ? parseIcsTimestamp(props.DTEND) : null;
          const endIso =
            end?.iso ??
            new Date(new Date(start.iso).getTime() + (start.allDay ? 86400000 : 3600000)).toISOString();
          events.push({
            externalUid:
              props.UID ||
              `ics_${start.iso}_${props.SUMMARY.slice(0, 24).replace(/\s+/g, '_')}`,
            title: unescapeIcsText(props.SUMMARY),
            description: props.DESCRIPTION ? unescapeIcsText(props.DESCRIPTION) : undefined,
            address: props.LOCATION ? unescapeIcsText(props.LOCATION) : undefined,
            startAt: start.iso,
            endAt: endIso,
            allDay: start.allDay,
          });
        }
      }
      inEvent = false;
      props = {};
      continue;
    }
    if (!inEvent) continue;
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx <= 0) continue;
    const rawKey = trimmed.slice(0, colonIdx);
    const key = rawKey.split(';')[0].toUpperCase();
    const val = trimmed.slice(colonIdx + 1);
    props[key] = val;
  }
  return events;
}
