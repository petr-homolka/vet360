import { useCallback, useEffect, useRef, useState } from 'react';
import type { OutboxMutation, OutboxQueue, SyncResult } from './outbox.js';

export function useOnlineStatus(): boolean {
  const [online, setOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return online;
}

export function useOutboxSync(
  outbox: OutboxQueue,
  sender: (mutation: OutboxMutation) => Promise<{ ok: boolean; status: number; error?: string }>,
  options: {
    enabled?: boolean;
    onSynced?: (summary: SyncResult) => void | Promise<void>;
  } = {}
) {
  const { enabled = true, onSynced } = options;
  const online = useOnlineStatus();
  const [pendingCount, setPendingCount] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncSummary, setLastSyncSummary] = useState<SyncResult | null>(null);

  const flushingRef = useRef(false);
  const senderRef = useRef(sender);
  senderRef.current = sender;
  const onSyncedRef = useRef(onSynced);
  onSyncedRef.current = onSynced;

  const refreshCount = useCallback(async () => {
    const items = await outbox.list();
    setPendingCount(items.length);
    return items.length;
  }, [outbox]);

  const syncNow = useCallback(async (): Promise<SyncResult | null> => {
    if (!online || !enabled || flushingRef.current) {
      await refreshCount();
      return null;
    }
    flushingRef.current = true;
    try {
      const items = await outbox.list();
      setPendingCount(items.length);
      if (items.length === 0) return null;

      setSyncing(true);
      const result = await outbox.flush((m) => senderRef.current(m));
      setLastSyncSummary(result);
      await refreshCount();
      if (result.syncedCount > 0 && onSyncedRef.current) {
        await onSyncedRef.current(result);
      }
      return result;
    } finally {
      flushingRef.current = false;
      setSyncing(false);
    }
  }, [enabled, online, outbox, refreshCount]);

  useEffect(() => {
    if (online && enabled) {
      void syncNow();
    } else {
      void refreshCount();
    }
  }, [enabled, online, refreshCount, syncNow]);

  return {
    online,
    pendingCount,
    syncing,
    lastSyncSummary,
    refreshCount,
    syncNow,
  };
}
