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
          : `Chyba API (${res.status})`;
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
