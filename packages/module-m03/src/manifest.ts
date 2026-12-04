import type { VetModuleManifest } from '@vet360/module-sdk';

export const M03_MANIFEST: VetModuleManifest = {
  id: 'M03',
  name: 'Sklad léčiv, šarže a Auto',
  description: 'Šarže, expirace, otevřené lahvičky, mobilní sklad v autě, ÚSKVBL a léková kniha.',
  defaultEnabled: true,
  navItems: [
    {
      id: 'm03-inventory',
      label: 'Sklad léčiv & Auto',
      route: '/inventory',
      surface: ['desktop', 'mobile', 'tablet'],
    },
  ],
};
