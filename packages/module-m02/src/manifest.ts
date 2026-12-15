import type { VetModuleManifest } from '@vet360/module-sdk';

export const M02_MANIFEST: VetModuleManifest = {
  id: 'M02',
  name: 'Kalendáře, rezervace a optimalizace tras',
  description: 'Kalendáře praxe a zvířat, blokace volna, žádosti o výjezd a plánování tras na mapě.',
  defaultEnabled: true,
  navItems: [
    {
      id: 'm02-calendars',
      label: 'Kalendáře & Trasy',
      route: '/calendars',
      surface: ['desktop', 'mobile', 'tablet'],
    },
  ],
};
