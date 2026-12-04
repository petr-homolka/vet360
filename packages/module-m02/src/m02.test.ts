import { describe, expect, it } from 'vitest';
import { buildIcsCalendar, optimizeRouteOffline } from './index.js';

describe('module-m02 route optimization, shared stable fees, and ICS export', () => {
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
  });

  it('exports valid iCalendar (.ics) feed', () => {
    const ics = buildIcsCalendar([
      {
        id: 'cal_1',
        practiceId: 'prac_jana',
        layer: 'vet_work',
        title: 'Výjezd: Bety',
        startAt: '2026-12-04T09:00:00.000Z',
        endAt: '2026-12-04T10:00:00.000Z',
        allDay: false,
        status: 'scheduled',
        createdAt: '2026-12-04T08:00:00.000Z',
      },
    ]);
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('SUMMARY:Výjezd: Bety');
    expect(ics).toContain('END:VCALENDAR');
  });
});
