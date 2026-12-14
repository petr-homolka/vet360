export interface ApiClientConfig {
  baseUrl?: string;
  getToken: () => string | null;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message);
  }
}

const DEV_FRONTEND_PORTS = new Set(['5171', '5172', '5173', '5174']);

export function resolveApiBaseUrl(explicitBaseUrl?: string): string {
  if (explicitBaseUrl !== undefined && explicitBaseUrl.trim() !== '') {
    return explicitBaseUrl.trim().replace(/\/+$/, '');
  }
  if (typeof window !== 'undefined') {
    if (DEV_FRONTEND_PORTS.has(window.location.port)) {
      return `${window.location.protocol}//${window.location.hostname}:3001`;
    }
    return '';
  }
  return 'http://localhost:3001';
}

export function formatHttpFallbackError(status: number): string {
  if (status === 401) {
    return 'Neplatný e-mail nebo heslo, případně vypršelo přihlášení.';
  }
  if (status === 403) {
    return 'Server odmítl přístup (HTTP 403). Nemáte oprávnění, nebo hosting blokuje spouštění PHP API.';
  }
  if (status === 404) {
    return 'Serverové API nebylo nalezeno (HTTP 404). Zkontrolujte .htaccess a nasazení složky /api/.';
  }
  if (status === 429) {
    return 'Příliš mnoho pokusů o přihlášení. Počkejte prosím několik minut a zkuste to znovu.';
  }
  if (status >= 500) {
    return `Dočasná chyba serveru nebo databáze (HTTP ${status}). Zkuste to prosím za okamžik.`;
  }
  return `Server vrátil neočekávanou odpověď (HTTP ${status}).`;
}

export function createApiClient(config: ApiClientConfig) {
  const baseUrl = resolveApiBaseUrl(config.baseUrl);

  async function request<T>(
    path: string,
    options: RequestInit = {}
  ): Promise<T> {
    const token = config.getToken();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(options.headers as Record<string, string> | undefined),
    };
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const res = await fetch(`${baseUrl}${path}`, {
      ...options,
      headers,
    });

    const text = await res.text();
    let parsed: unknown = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = text;
    }

    if (!res.ok) {
      const msg =
        typeof parsed === 'object' && parsed !== null && 'error' in parsed
          ? String((parsed as { error: unknown }).error)
          : formatHttpFallbackError(res.status);
      throw new ApiError(res.status, msg);
    }

    return parsed as T;
  }

  return {
    get: <T>(path: string) => request<T>(path, { method: 'GET' }),
    post: <T>(path: string, body: unknown) =>
      request<T>(path, { method: 'POST', body: JSON.stringify(body) }),
    patch: <T>(path: string, body: unknown) =>
      request<T>(path, { method: 'PATCH', body: JSON.stringify(body) }),
    del: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
  };
}
