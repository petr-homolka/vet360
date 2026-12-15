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
export function estimateTrafficDelay(
  baseMinutes: number,
  hour = new Date().getHours()
): { trafficMinutes: number; trafficLevel: 'low' | 'moderate' | 'heavy' } {
  if (baseMinutes <= 0) return { trafficMinutes: 0, trafficLevel: 'low' };
  const isPeak = (hour >= 7 && hour <= 9) || (hour >= 15 && hour <= 18);
  const ratio = isPeak ? 0.18 : 0.06;
  const trafficMinutes = Math.max(isPeak ? 2 : 1, Math.round(baseMinutes * ratio));
  const trafficLevel = isPeak ? (baseMinutes > 45 ? 'heavy' : 'moderate') : 'low';
  return { trafficMinutes, trafficLevel };
}

export function optimizeRouteOffline(
  start: { lat: number; lng: number },
  rawStops: RouteStopInput[],
  options?: {
    waypoints?: Array<{ lat: number; lng: number }>;
    departureHour?: number;
    preserveOrder?: boolean;
  }
): RouteOptimizationResult {
  const ordered: RouteStopInput[] = [];
  if (options?.preserveOrder) {
    ordered.push(...rawStops);
  } else {
    const remaining = [...rawStops];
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

    const baseKm = Number((haversineKm(start, s) * 1.25).toFixed(1));

    return {
      ...s,
      order: idx + 1,
      distanceKmFromPrev: km,
      distanceFromBaseKm: baseKm,
      travelMinutesFromPrev: mins,
      sharedFeeFactor: Number((1 / groupSize).toFixed(2)),
    };
  });

  const returnKm =
    stops.length > 0 ? Number((haversineKm(prev, start) * 1.25).toFixed(1)) : 0;
  const returnMinutes =
    returnKm < 0.2 ? 0 : Math.max(3, Math.round((returnKm / 52) * 60));
  totalKm = Number((totalKm + returnKm).toFixed(1));
  totalMinutes += returnMinutes;

  const wps = options?.waypoints ?? [];
  const geometry: Array<[number, number]> = [[start.lat, start.lng]];
  for (const s of stops) {
    geometry.push([s.lat, s.lng]);
  }
  if (stops.length > 0) {
    geometry.push([start.lat, start.lng]);
  }
  if (wps.length > 0 && geometry.length > 1) {
    geometry.splice(1, 0, ...wps.map((w) => [w.lat, w.lng] as [number, number]));
  }
  const { trafficMinutes, trafficLevel } = estimateTrafficDelay(
    totalMinutes,
    options?.departureHour
  );

  return {
    source: 'haversine-offline',
    totalKm,
    totalMinutes,
    returnKm,
    returnMinutes,
    trafficMinutes,
    trafficLevel,
    geometry,
    alternatives: [
      {
        id: 'alt_primary',
        label: 'Nejrychlejší okruh',
        totalKm,
        totalMinutes,
        returnKm,
        returnMinutes,
        trafficMinutes,
        geometry,
      },
    ],
    stops,
  };
}

export async function optimizeRouteWithOsrm(
  start: { lat: number; lng: number },
  rawStops: RouteStopInput[],
  options?: {
    waypoints?: Array<{ lat: number; lng: number }>;
    departureHour?: number;
    preserveOrder?: boolean;
  }
): Promise<RouteOptimizationResult> {
  if (rawStops.length === 0) {
    return {
      source: 'haversine-offline',
      totalKm: 0,
      totalMinutes: 0,
      returnKm: 0,
      returnMinutes: 0,
      trafficMinutes: 0,
      trafficLevel: 'low',
      geometry: [[start.lat, start.lng]],
      alternatives: [],
      stops: [],
    };
  }
  const offline = optimizeRouteOffline(start, rawStops, options);
  const wps = options?.waypoints ?? [];
  try {
    const allPoints = [
      start,
      ...offline.stops.slice(0, 1).map((s) => ({ lat: s.lat, lng: s.lng })),
      ...wps,
      ...offline.stops.slice(1).map((s) => ({ lat: s.lat, lng: s.lng })),
      start,
    ];
    const coords = allPoints.map((p) => `${p.lng},${p.lat}`).join(';');
    const resp = await fetch(
      `https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=geojson&alternatives=true`,
      { signal: AbortSignal.timeout(4500) }
    );
    if (resp.ok) {
      const data = (await resp.json()) as {
        routes?: Array<{
          distance: number;
          duration: number;
          geometry?: { coordinates?: Array<[number, number]> };
          legs?: Array<{ distance: number; duration: number }>;
        }>;
      };
      const primary = data.routes?.[0];
      if (primary && primary.legs) {
        let legIdx = 0;
        const stops = offline.stops.map((s, idx) => {
          const leg = primary.legs![legIdx];
          if (idx === 0 && wps.length > 0) {
            legIdx += wps.length + 1;
          } else {
            legIdx += 1;
          }
          return {
            ...s,
            distanceKmFromPrev: leg
              ? Number((leg.distance / 1000).toFixed(1))
              : s.distanceKmFromPrev,
            travelMinutesFromPrev: leg
              ? Math.round(leg.duration / 60)
              : s.travelMinutesFromPrev,
          };
        });
        const returnLeg = primary.legs[legIdx] ?? primary.legs[primary.legs.length - 1];
        const returnKm = returnLeg
          ? Number((returnLeg.distance / 1000).toFixed(1))
          : offline.returnKm ?? 0;
        const returnMinutes = returnLeg
          ? Math.round(returnLeg.duration / 60)
          : offline.returnMinutes ?? 0;
        const totalMinutes = Math.round(primary.duration / 60);
        const totalKm = Number((primary.distance / 1000).toFixed(1));
        const { trafficMinutes, trafficLevel } = estimateTrafficDelay(
          totalMinutes,
          options?.departureHour
        );
        const toLatLng = (coordsArr?: Array<[number, number]>): Array<[number, number]> =>
          (coordsArr ?? []).map(([lng, lat]) => [lat, lng]);
        const primaryGeom = toLatLng(primary.geometry?.coordinates);
        const alternatives = (data.routes ?? []).slice(0, 3).map((r, i) => {
          const mins = Math.round(r.duration / 60);
          const tr = estimateTrafficDelay(mins, options?.departureHour);
          const altRet = r.legs?.[legIdx] ?? r.legs?.[r.legs.length - 1];
          return {
            id: `alt_${i}`,
            label: i === 0 ? 'Nejrychlejší okruh' : `Alternativa ${i}`,
            totalKm: Number((r.distance / 1000).toFixed(1)),
            totalMinutes: mins,
            returnKm: altRet ? Number((altRet.distance / 1000).toFixed(1)) : returnKm,
            returnMinutes: altRet ? Math.round(altRet.duration / 60) : returnMinutes,
            trafficMinutes: tr.trafficMinutes,
            geometry: toLatLng(r.geometry?.coordinates),
          };
        });
        return {
          source: 'osrm-live',
          totalKm,
          totalMinutes,
          returnKm,
          returnMinutes,
          trafficMinutes,
          trafficLevel,
          geometry: primaryGeom.length > 1 ? primaryGeom : offline.geometry,
          alternatives: alternatives.length > 0 ? alternatives : offline.alternatives,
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

export interface GeocodedAddress {
  label: string;
  shortLabel: string;
  lat: number;
  lng: number;
}

function formatCzechAddress(item: {
  display_name?: string;
  address?: Record<string, string>;
}): { label: string; shortLabel: string } {
  const a = item.address ?? {};
  const road = a.road || a.pedestrian || a.footway || a.suburb || a.hamlet || '';
  const house = a.house_number ? ` ${a.house_number}` : '';
  const city = a.city || a.town || a.village || a.municipality || '';
  const postcode = a.postcode || '';
  const streetPart = `${road}${house}`.trim();
  const cityPart = [postcode, city].filter(Boolean).join(' ').trim();
  const shortLabel =
    [streetPart, city].filter(Boolean).join(', ') ||
    (item.display_name ?? '').split(',').slice(0, 2).join(',').trim();
  const label =
    [streetPart, cityPart].filter(Boolean).join(', ') ||
    (item.display_name ?? shortLabel);
  return { label, shortLabel: shortLabel || label };
}

/** Live Czech/Slovak address autocomplete via OpenStreetMap Nominatim */
export async function searchCzechAddresses(query: string): Promise<GeocodedAddress[]> {
  const q = query.trim();
  if (q.length < 2 || typeof fetch === 'undefined') return [];
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&countrycodes=cz,sk&limit=7&accept-language=cs&q=${encodeURIComponent(q)}`;
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) return [];
    const data = (await res.json()) as Array<{
      lat: string;
      lon: string;
      display_name?: string;
      address?: Record<string, string>;
    }>;
    return (data ?? [])
      .map((item) => {
        const lat = Number(item.lat);
        const lng = Number(item.lon);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
        const { label, shortLabel } = formatCzechAddress(item);
        return { label, shortLabel, lat, lng };
      })
      .filter((x): x is GeocodedAddress => x !== null);
  } catch {
    return [];
  }
}

/** Reverse geocode coordinates into a Czech street/city label */
export async function reverseGeocodeCzech(lat: number, lng: number): Promise<string> {
  if (typeof fetch === 'undefined') return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=json&addressdetails=1&accept-language=cs&lat=${lat}&lon=${lng}`;
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
    const item = (await res.json()) as {
      display_name?: string;
      address?: Record<string, string>;
    };
    return formatCzechAddress(item).shortLabel || `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  } catch {
    return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  }
}

/** Build a Google Maps multi-stop turn-by-turn navigation URL */
export function buildGoogleMapsMultiStopUrl(
  origin: { lat: number; lng: number },
  stops: Array<{ lat: number; lng: number }>,
  returnToOrigin = true
): string {
  if (stops.length === 0) {
    return `https://www.google.com/maps/search/?api=1&query=${origin.lat},${origin.lng}`;
  }
  const originStr = `${origin.lat},${origin.lng}`;
  const destination = returnToOrigin ? originStr : `${stops[stops.length - 1].lat},${stops[stops.length - 1].lng}`;
  const midStops = returnToOrigin ? stops : stops.slice(0, -1);
  const waypointsParam =
    midStops.length > 0
      ? `&waypoints=${encodeURIComponent(midStops.map((s) => `${s.lat},${s.lng}`).join('|'))}`
      : '';
  return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(originStr)}&destination=${encodeURIComponent(destination)}${waypointsParam}&travelmode=driving`;
}
