import type { VetModuleManifest } from '@vet360/module-sdk';

export const M02_MANIFEST: VetModuleManifest = {
  id: 'M02',
  name: 'Kalendáře, rezervace a optimalizace tras',
  description: '8 vrstev kalendářů, blokace volna, schvalování žádostí o výjezd a OSRM trasy.',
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
