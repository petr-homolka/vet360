import { useEffect, useRef } from 'react';
import type { createApiClient } from './apiClient.js';

export type ActivityAppSurface = 'desktop' | 'mobile' | 'tablet' | 'portal';

const IDLE_THRESHOLD_MS = 5 * 60 * 1000; // 5 minutes without interaction = idle
const TICK_INTERVAL_MS = 30 * 1000; // check every 30s, flush every 60s

function getOrCreateSessionId(surface: ActivityAppSurface): string {
  if (typeof window === 'undefined') return `act_${surface}_ssr`;
  const key = `vetivo_act_session_${surface}`;
  try {
    const existing = window.sessionStorage.getItem(key);
    if (existing) return existing;
    const next = `act_${surface}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    window.sessionStorage.setItem(key, next);
    return next;
  } catch {
    return `act_${surface}_${Date.now().toString(36)}`;
  }
}

/**
 * Lightweight, visibility- and idle-aware activity tracker.
 * Counts only real active time while the browser tab is visible and the user
 * interacted within the last 5 minutes. Never throws UI errors.
 */
export function useActivityTracker(options: {
  api: ReturnType<typeof createApiClient>;
  enabled: boolean;
  appSurface: ActivityAppSurface;
  section: string;
}): void {
  const { api, enabled, appSurface, section } = options;
  const sessionIdRef = useRef<string>('');
  const lastInteractionRef = useRef<number>(Date.now());
  const pendingSecondsRef = useRef<number>(0);
  const lastTickRef = useRef<number>(Date.now());
  const sectionRef = useRef<string>(section);
  sectionRef.current = section;

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;
    if (!sessionIdRef.current) {
      sessionIdRef.current = getOrCreateSessionId(appSurface);
    }

    const markInteraction = () => {
      lastInteractionRef.current = Date.now();
    };

    const sendPing = (deltaSeconds: number, currentSection: string) => {
      if (!enabled) return;
      void api
        .post('/api/v1/activity/heartbeat', {
          sessionId: sessionIdRef.current,
          appSurface,
          section: currentSection,
          deltaSeconds: Math.max(0, Math.min(120, Math.round(deltaSeconds))),
        })
        .catch(() => undefined);
    };

    const accumulate = () => {
      const now = Date.now();
      const elapsedSec = Math.floor((now - lastTickRef.current) / 1000);
      lastTickRef.current = now;
      const isVisible = document.visibilityState === 'visible';
      const isActive = now - lastInteractionRef.current <= IDLE_THRESHOLD_MS;
      if (isVisible && isActive && elapsedSec > 0 && elapsedSec <= 90) {
        pendingSecondsRef.current += elapsedSec;
      }
    };

    const flush = (forceEvenIfZero = false) => {
      accumulate();
      const delta = pendingSecondsRef.current;
      if (delta > 0 || forceEvenIfZero) {
        pendingSecondsRef.current = 0;
        sendPing(delta, sectionRef.current);
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flush(false);
      } else {
        lastTickRef.current = Date.now();
        lastInteractionRef.current = Date.now();
      }
    };

    const handlePageHide = () => flush(false);

    window.addEventListener('pointerdown', markInteraction, { passive: true });
    window.addEventListener('keydown', markInteraction, { passive: true });
    window.addEventListener('scroll', markInteraction, { passive: true });
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageHide);

    const timer = window.setInterval(() => {
      accumulate();
      if (pendingSecondsRef.current >= 55) {
        flush(false);
      }
    }, TICK_INTERVAL_MS);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener('pointerdown', markInteraction);
      window.removeEventListener('keydown', markInteraction);
      window.removeEventListener('scroll', markInteraction);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [api, appSurface, enabled]);

  // Send immediate ping whenever user enters a new section (or logs in)
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;
    if (!sessionIdRef.current) {
      sessionIdRef.current = getOrCreateSessionId(appSurface);
    }
    const delta = pendingSecondsRef.current;
    pendingSecondsRef.current = 0;
    lastTickRef.current = Date.now();
    lastInteractionRef.current = Date.now();
    void api
      .post('/api/v1/activity/heartbeat', {
        sessionId: sessionIdRef.current,
        appSurface,
        section,
        deltaSeconds: Math.max(0, Math.min(120, Math.round(delta))),
      })
      .catch(() => undefined);
  }, [api, appSurface, enabled, section]);
}
