export async function registerVet360ServiceWorker(
  swUrl = './sw.js'
): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return null;
  }
  if (!('serviceWorker' in navigator)) {
    return null;
  }
  const host = window.location?.hostname ?? '';
  const isLocal = host === 'localhost' || host === '127.0.0.1';
  if (!window.isSecureContext && !isLocal) {
    return null;
  }

  try {
    const registration = await navigator.serviceWorker.register(swUrl);
    registration.addEventListener('updatefound', () => {
      const installing = registration.installing;
      if (!installing) return;
      installing.addEventListener('statechange', () => {
        if (installing.state === 'installed' && navigator.serviceWorker.controller) {
          installing.postMessage({ type: 'SKIP_WAITING' });
        }
      });
    });
    return registration;
  } catch {
    return null;
  }
}

export async function clearVet360OfflineCache(): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }
  try {
    navigator.serviceWorker.controller?.postMessage({ type: 'CLEAR_API_CACHE' });
    const reg = await navigator.serviceWorker.getRegistration();
    reg?.active?.postMessage({ type: 'CLEAR_API_CACHE' });
  } catch {
    // ignore offline/SW unavailability
  }
}
