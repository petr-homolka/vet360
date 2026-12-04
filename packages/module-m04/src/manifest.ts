import type { VetModuleManifest } from '@vet360/module-sdk';

export const M04_MANIFEST: VetModuleManifest = {
  id: 'M04',
  name: 'Účtenky, faktury, EET 2.0 a banka',
  description: 'Pokladna, fakturace, SPAYD QR platby, EET 2.0 (180/2026 Sb.), párování banky a exporty.',
  defaultEnabled: true,
  navItems: [
    {
      id: 'm04-billing',
      label: 'Doklady & EET 2.0',
      route: '/billing',
      surface: ['desktop', 'mobile', 'tablet', 'portal'],
    },
  ],
};
