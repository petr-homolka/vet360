import { describe, expect, it, vi } from 'vitest';
import { EventBus, ModuleRegistry, type VetModuleManifest } from './index.js';

describe('module-sdk strict module independence', () => {
  it('registers, toggles, and isolates modules without cross-module crashes', async () => {
    const bus = new EventBus();
    const registry = new ModuleRegistry(bus, { M01: true, M03: false });
    const onVisitSpy = vi.fn();

    const m01: VetModuleManifest = {
      id: 'M01',
      name: 'Klinické návštěvy',
      description: 'Zápis návštěv',
      defaultEnabled: true,
      navItems: [{ id: 'visits', label: 'Návštěvy', route: '/visits', surface: ['desktop', 'mobile'] }],
    };

    const m03: VetModuleManifest = {
      id: 'M03',
      name: 'Sklad léčiv',
      description: 'Šarže a auto',
      defaultEnabled: true,
      navItems: [{ id: 'stock', label: 'Sklad', route: '/stock', surface: ['desktop'] }],
      registerEvents: (b) => b.on('visit.confirmed', onVisitSpy),
    };

    registry.register(m01);
    registry.register(m03);

    // M03 is disabled -> nav item hidden and event handler inactive
    expect(registry.getNavItems('desktop').map((i) => i.id)).toEqual(['visits']);
    await bus.emit('visit.confirmed', {
      practiceId: 'p1',
      visitId: 'v1',
      patientId: 'pat1',
      locationId: 'loc1',
      visitDate: '2026-12-04',
      medications: [],
    });
    expect(onVisitSpy).not.toHaveBeenCalled();

    // Enable M03 -> reacts automatically; disable M01 -> M03 stays active
    registry.setFlags({ M01: false, M03: true });
    expect(registry.getNavItems('desktop').map((i) => i.id)).toEqual(['stock']);
    await bus.emit('visit.confirmed', {
      practiceId: 'p1',
      visitId: 'v2',
      patientId: 'pat1',
      locationId: 'loc1',
      visitDate: '2026-12-04',
      medications: [],
    });
    expect(onVisitSpy).toHaveBeenCalledTimes(1);
  });
});
