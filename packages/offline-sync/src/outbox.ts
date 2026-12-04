import { createDefaultStorage, type KeyValueStorage } from './storage.js';

export interface OutboxMutation {
  id: string;
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  path: string;
  body: unknown;
  createdAt: string;
  attempts: number;
  lastError?: string;
  conflict?: boolean;
}

export interface SyncResult {
  syncedCount: number;
  failedCount: number;
  conflictCount: number;
}

export class OutboxQueue {
  private readonly storageKey: string;

  constructor(
    private readonly storage: KeyValueStorage = createDefaultStorage(),
    namespace = 'default'
  ) {
    this.storageKey = `vet360:outbox:${namespace}`;
  }

  async list(): Promise<OutboxMutation[]> {
    const raw = await this.storage.getItem(this.storageKey);
    if (!raw) return [];
    try {
      return JSON.parse(raw) as OutboxMutation[];
    } catch {
      return [];
    }
  }

  async enqueue(
    mutation: Omit<OutboxMutation, 'id' | 'createdAt' | 'attempts'>
  ): Promise<OutboxMutation> {
    const items = await this.list();
    const entry: OutboxMutation = {
      ...mutation,
      id: `mut_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      createdAt: new Date().toISOString(),
      attempts: 0,
    };
    items.push(entry);
    await this.storage.setItem(this.storageKey, JSON.stringify(items));
    return entry;
  }

  async remove(id: string): Promise<void> {
    const items = await this.list();
    const next = items.filter((i) => i.id !== id);
    await this.storage.setItem(this.storageKey, JSON.stringify(next));
  }

  async flush(
    sender: (mutation: OutboxMutation) => Promise<{ ok: boolean; status: number; error?: string }>
  ): Promise<SyncResult> {
    const items = await this.list();
    const remaining: OutboxMutation[] = [];
    let syncedCount = 0;
    let failedCount = 0;
    let conflictCount = 0;

    for (const item of items) {
      if (item.conflict) {
        remaining.push(item);
        conflictCount++;
        continue;
      }
      try {
        const res = await sender(item);
        if (res.ok) {
          syncedCount++;
        } else if (res.status === 409 || res.status === 412) {
          conflictCount++;
          remaining.push({
            ...item,
            attempts: item.attempts + 1,
            conflict: true,
            lastError: res.error ?? 'Konflikt při synchronizaci',
          });
        } else {
          failedCount++;
          remaining.push({
            ...item,
            attempts: item.attempts + 1,
            lastError: res.error ?? `HTTP ${res.status}`,
          });
        }
      } catch (err) {
        failedCount++;
        remaining.push({
          ...item,
          attempts: item.attempts + 1,
          lastError: err instanceof Error ? err.message : 'Síťová chyba',
        });
      }
    }

    await this.storage.setItem(this.storageKey, JSON.stringify(remaining));
    return { syncedCount, failedCount, conflictCount };
  }
}
