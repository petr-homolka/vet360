import type { ModuleId, PracticeModuleFlags } from '@vet360/shared-domain';

export type VetEventName =
  | 'visit.confirmed'
  | 'inventory.batch_deducted'
  | 'invoice.issued'
  | 'appointment.requested'
  | 'appointment.approved';

export interface VetEventPayloads {
  'visit.confirmed': {
    practiceId: string;
    visitId: string;
    patientId: string;
    locationId: string;
    visitDate: string;
    medications: Array<{
      batchId?: string;
      catalogItemId?: string;
      quantity: number;
      isOffLabel: boolean;
      offLabelJustification?: string;
    }>;
  };
  'inventory.batch_deducted': {
    practiceId: string;
    batchId: string;
    quantity: number;
  };
  'invoice.issued': {
    practiceId: string;
    documentId: string;
    totalGross: number;
  };
  'appointment.requested': {
    practiceId: string;
    requestId: string;
    clientId: string;
  };
  'appointment.approved': {
    practiceId: string;
    requestId: string;
    scheduledAt: string;
  };
}

export type EventHandler<K extends VetEventName> = (
  payload: VetEventPayloads[K]
) => Promise<void> | void;

export class EventBus {
  private listeners = new Map<VetEventName, Set<EventHandler<never>>>();

  on<K extends VetEventName>(event: K, handler: EventHandler<K>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(handler as EventHandler<never>);
    return () => {
      set?.delete(handler as EventHandler<never>);
    };
  }

  async emit<K extends VetEventName>(
    event: K,
    payload: VetEventPayloads[K]
  ): Promise<{ handledCount: number; errors: Error[] }> {
    const set = this.listeners.get(event);
    if (!set || set.size === 0) {
      return { handledCount: 0, errors: [] };
    }
    const errors: Error[] = [];
    let handledCount = 0;
    for (const handler of Array.from(set)) {
      try {
        await (handler as EventHandler<K>)(payload);
        handledCount++;
      } catch (err) {
        errors.push(err instanceof Error ? err : new Error(String(err)));
      }
    }
    return { handledCount, errors };
  }
}

export interface ModuleNavItem {
  id: string;
  label: string;
  route: string;
  surface: ('desktop' | 'mobile' | 'tablet' | 'portal')[];
}

export interface VetModuleManifest {
  id: ModuleId;
  name: string;
  description: string;
  defaultEnabled: boolean;
  navItems: ModuleNavItem[];
  registerEvents?: (bus: EventBus) => () => void;
}

export const DEFAULT_MODULE_FLAGS: PracticeModuleFlags = {
  M01: true,
  M02: true,
  M03: true,
  M04: true,
  M05: false,
  M06: false,
  M07: true,
  M08: false,
  M09: false,
  M10: false,
  M11: false,
  M12: false,
  M13: false,
};

export class ModuleRegistry {
  private manifests = new Map<ModuleId, VetModuleManifest>();
  private unsubscribers = new Map<ModuleId, () => void>();
  private flags: PracticeModuleFlags;

  constructor(
    private readonly bus: EventBus,
    initialFlags: Partial<PracticeModuleFlags> = {}
  ) {
    this.flags = { ...DEFAULT_MODULE_FLAGS, ...initialFlags };
  }

  register(manifest: VetModuleManifest): void {
    this.manifests.set(manifest.id, manifest);
    this.syncSubscription(manifest.id);
  }

  setFlags(nextFlags: Partial<PracticeModuleFlags>): void {
    this.flags = { ...this.flags, ...nextFlags };
    for (const id of this.manifests.keys()) {
      this.syncSubscription(id);
    }
  }

  isEnabled(id: ModuleId): boolean {
    return Boolean(this.flags[id]) && this.manifests.has(id);
  }

  getActiveManifests(): VetModuleManifest[] {
    return Array.from(this.manifests.values()).filter((m) => this.flags[m.id]);
  }

  getNavItems(surface: 'desktop' | 'mobile' | 'tablet' | 'portal'): ModuleNavItem[] {
    return this.getActiveManifests().flatMap((m) =>
      m.navItems.filter((item) => item.surface.includes(surface))
    );
  }

  private syncSubscription(id: ModuleId): void {
    const existingUnsub = this.unsubscribers.get(id);
    if (existingUnsub) {
      existingUnsub();
      this.unsubscribers.delete(id);
    }
    const manifest = this.manifests.get(id);
    if (manifest && this.flags[id] && manifest.registerEvents) {
      this.unsubscribers.set(id, manifest.registerEvents(this.bus));
    }
  }
}
