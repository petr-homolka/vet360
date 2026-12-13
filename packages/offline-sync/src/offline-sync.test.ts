import { describe, expect, it } from 'vitest';
import {
  MemoryStorage,
  OutboxQueue,
  clearVet360OfflineCache,
  decryptDraft,
  encryptDraft,
  registerVet360ServiceWorker,
} from './index.js';

describe('offline-sync outbox, service worker, and encrypted drafts', () => {
  it('queues mutations offline and handles success, retry, and 409 conflicts', async () => {
    const queue = new OutboxQueue(new MemoryStorage(), 'test');
    await queue.enqueue({ method: 'POST', path: '/api/v1/clients', body: { name: 'A' } });
    await queue.enqueue({ method: 'POST', path: '/api/v1/visits', body: { id: 'v1' } });
    await queue.enqueue({ method: 'POST', path: '/api/v1/stock', body: { qty: -1 } });

    const res = await queue.flush(async (mut) => {
      if (mut.path.endsWith('/clients')) return { ok: true, status: 201 };
      if (mut.path.endsWith('/visits')) return { ok: false, status: 503, error: 'Offline' };
      return { ok: false, status: 409, error: 'Šarže již vyčerpána' };
    });

    expect(res).toEqual({ syncedCount: 1, failedCount: 1, conflictCount: 1 });
    const left = await queue.list();
    expect(left).toHaveLength(2);
    expect(left.find((x) => x.path.endsWith('/stock'))?.conflict).toBe(true);

    // Reconnect flush succeeds for the retried mutation, keeps conflict item flagged
    const reconnect = await queue.flush(async () => ({ ok: true, status: 201 }));
    expect(reconnect).toEqual({ syncedCount: 1, failedCount: 0, conflictCount: 1 });
    const remaining = await queue.list();
    expect(remaining).toHaveLength(1);
    expect(remaining[0].conflict).toBe(true);
  });

  it('encrypts and decrypts sensitive field drafts with AES-GCM', async () => {
    const secret = 'vet-pin-2026';
    const payload = JSON.stringify({ patient: 'Bety', note: 'Kolika 38.1 C' });
    const cipher = await encryptDraft(payload, secret);
    expect(cipher).not.toContain('Kolika');
    const plain = await decryptDraft(cipher, secret);
    expect(plain).toBe(payload);
  });

  it('no-ops SW helpers safely outside browser DOM', async () => {
    const reg = await registerVet360ServiceWorker();
    expect(reg).toBeNull();
    await expect(clearVet360OfflineCache()).resolves.toBeUndefined();
  });
});
