import type { VetModuleManifest } from '@vet360/module-sdk';

export const M01_MANIFEST: VetModuleManifest = {
  id: 'M01',
  name: 'Klinická dokumentace a návštěvy',
  description: 'SOAP zápis, případy, dávkování, šablony rad a hlídání kontrol.',
  defaultEnabled: true,
  navItems: [
    {
      id: 'm01-visits',
      label: 'Klinické návštěvy',
      route: '/visits',
      surface: ['desktop', 'mobile', 'tablet'],
    },
  ],
};
