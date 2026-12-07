import { describe, expect, it } from 'vitest';
import { buildIcsCalendar, optimizeRouteOffline, parseIcsCalendar } from './index.js';

describe('module-m02 route optimization, shared stable fees, and ICS export/import', () => {
  it('orders stops by nearest neighbor and splits stable fee across clients at same coordinates', () => {
    const result = optimizeRouteOffline(
      { lat: 49.7815, lng: 14.6869 }, // Benešov
      [
        { id: 's1', label: 'Vlašim – Želvy', lat: 49.7066, lng: 14.8986 },
        { id: 's2', label: 'Stáj Podlesí (majitel A)', lat: 49.7542, lng: 14.5336, stableGroupKey: 'podlesi' },
        { id: 's3', label: 'Stáj Podlesí (majitel B)', lat: 49.7542, lng: 14.5336, stableGroupKey: 'podlesi' },
      ]
    );

    expect(result.source).toBe('haversine-offline');
    expect(result.stops[0].label).toContain('Stáj Podlesí');
    expect(result.stops[1].label).toContain('Stáj Podlesí');
    expect(result.stops[0].sharedFeeFactor).toBe(0.5);
    expect(result.stops[1].sharedFeeFactor).toBe(0.5);
    expect(result.stops[2].sharedFeeFactor).toBe(1);
    expect(result.totalKm).toBeGreaterThan(0);
    expect(result.returnKm).toBeGreaterThan(0);
    expect(result.returnMinutes).toBeGreaterThan(0);
    const stopsSum = result.stops.reduce((acc, s) => acc + s.distanceKmFromPrev, 0);
    expect(result.totalKm).toBe(Number((stopsSum + (result.returnKm ?? 0)).toFixed(1)));
    expect(result.geometry?.[0]).toEqual([49.7815, 14.6869]);
    expect(result.geometry?.[result.geometry.length - 1]).toEqual([49.7815, 14.6869]);
  });

  it('exports valid iCalendar (.ics) feed, masks private events when requested, and parses ICS back', () => {
    const ics = buildIcsCalendar(
      [
        {
          id: 'cal_1',
          practiceId: 'prac_jana',
          layer: 'vet_work',
          title: 'Výjezd: Bety',
          address: 'Stáj Podlesí 4',
          startAt: '2026-12-04T09:00:00.000Z',
          endAt: '2026-12-04T10:00:00.000Z',
          allDay: false,
          status: 'scheduled',
          createdAt: '2026-12-04T08:00:00.000Z',
        },
        {
          id: 'cal_priv',
          practiceId: 'prac_jana',
          layer: 'personal',
          title: 'Zubař Praha',
          description: 'Soukromý detail',
          address: 'Praha 2',
          isPrivate: true,
          startAt: '2026-12-04T13:00:00.000Z',
          endAt: '2026-12-04T14:00:00.000Z',
          allDay: false,
          status: 'scheduled',
          createdAt: '2026-12-04T08:00:00.000Z',
        },
      ],
      'Vet360 Pracovní',
      { maskPrivateAsBusy: true }
    );
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('SUMMARY:Výjezd: Bety');
    expect(ics).toContain('LOCATION:Stáj Podlesí 4');
    expect(ics).toContain('SUMMARY:Obsazeno (soukromé)');
    expect(ics).not.toContain('Zubař Praha');
    expect(ics).toContain('END:VCALENDAR');

    const parsed = parseIcsCalendar(ics);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].title).toBe('Výjezd: Bety');
    expect(parsed[0].address).toBe('Stáj Podlesí 4');
    expect(parsed[1].title).toBe('Obsazeno (soukromé)');
  });
});
