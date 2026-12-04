import type { VetModuleManifest } from '@vet360/module-sdk';

export const M11_MANIFEST: VetModuleManifest = {
  id: 'M11',
  name: 'AI asistent (vypínatelný)',
  description: 'Diktování návštěv, AI příjem léčiv z fotky krabičky/dodáku, import zpráv a klinická doporučení.',
  defaultEnabled: false,
  navItems: [
    {
      id: 'm11-ai',
      label: 'AI asistent',
      route: '/ai',
      surface: ['desktop', 'mobile', 'tablet'],
    },
  ],
};
