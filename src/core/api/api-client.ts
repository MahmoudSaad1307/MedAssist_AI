import { env } from '@/core/config/env';
import { ApiError } from './api-error';

export interface RequestOptions extends RequestInit {
  params?: Record<string, string | number | boolean | null | undefined>;
  timeoutMs?: number;
  skipAuthRefresh?: boolean;
  skipSandbox?: boolean;
}

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const REFRESH_SKIP_PATHS = new Set([
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/refresh',
  '/api/auth/logout',
  '/api/auth/me',
]);

let refreshPromise: Promise<boolean> | null = null;
let unauthorizedHandler: (() => void) | null = null;
let sandboxHeadersProvider: (() => Record<string, string>) | null = null;

export function registerUnauthorizedHandler(handler: () => void): void {
  unauthorizedHandler = handler;
}

export function registerSandboxHeadersProvider(provider: (() => Record<string, string>) | null): void {
  sandboxHeadersProvider = provider;
}

export function getActiveSandboxHeaders(): Record<string, string> {
  return sandboxHeadersProvider ? sandboxHeadersProvider() : {};
}

export function getCsrfTokenFromCookie(): string | null {
  try {
    if (typeof document === 'undefined' || !document.cookie) return null;
    const match = document.cookie
      .split('; ')
      .find((entry) => entry.startsWith('ma_csrf='));
    return match ? decodeURIComponent(match.slice('ma_csrf='.length)) : null;
  } catch {
    return null;
  }
}

export class ApiClient {
  private baseUrl: string;
  private defaultTimeoutMs: number;

  constructor(baseUrl = env.apiBaseUrl, defaultTimeoutMs = 15000) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.defaultTimeoutMs = defaultTimeoutMs;
  }

  /**
   * Builds the fully-qualified URL with query parameters
   */
  private buildUrl(path: string, params?: RequestOptions['params']): string {
    const cleanPath = path.startsWith('/') ? path : `/${path}`;
    const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
    const url = new URL(`${this.baseUrl}${cleanPath}`, origin);

    if (params) {
      Object.entries(params).forEach(([key, val]) => {
        if (val !== undefined && val !== null) {
          url.searchParams.set(key, String(val));
        }
      });
    }

    return url.toString();
  }

  private async tryRefreshSession(): Promise<boolean> {
    if (!refreshPromise) {
      refreshPromise = (async () => {
        try {
          const headers = new Headers({ 'Content-Type': 'application/json' });
          const csrf = getCsrfTokenFromCookie();
          if (csrf) headers.set('X-CSRF-Token', csrf);
          const res = await fetch(this.buildUrl('/api/auth/refresh'), {
            method: 'POST',
            headers,
            credentials: 'include',
          });
          return res.ok;
        } catch {
          return false;
        } finally {
          refreshPromise = null;
        }
      })();
    }
    return refreshPromise;
  }

  /**
   * Main fetch method with cookie credentials, CSRF header, 401 refresh, timeout, and ApiError conversion
   */
  public async request<TResponse>(path: string, options: RequestOptions = {}): Promise<TResponse> {
    const {
      params,
      timeoutMs = this.defaultTimeoutMs,
      headers,
      skipAuthRefresh = false,
      skipSandbox = false,
      ...customConfig
    } = options;
    const url = this.buildUrl(path, params);
    const method = (customConfig.method || 'GET').toUpperCase();

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    const reqHeaders = new Headers(headers);
    if (!reqHeaders.has('Content-Type') && !(customConfig.body instanceof FormData)) {
      reqHeaders.set('Content-Type', 'application/json');
    }
    if (UNSAFE_METHODS.has(method) && !reqHeaders.has('X-CSRF-Token')) {
      const csrf = getCsrfTokenFromCookie();
      if (csrf) reqHeaders.set('X-CSRF-Token', csrf);
    }
    const cleanPath = path.startsWith('/') ? path : `/${path}`;
    if (!skipSandbox && !cleanPath.startsWith('/api/internal')) {
      const sandboxHeaders = getActiveSandboxHeaders();
      for (const [key, val] of Object.entries(sandboxHeaders)) {
        if (val && !reqHeaders.has(key)) {
          reqHeaders.set(key, val);
        }
      }
    }

    try {
      const response = await fetch(url, {
        ...customConfig,
        method,
        credentials: 'include',
        headers: reqHeaders,
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (response.ok) {
        if (response.status === 204) {
          return {} as TResponse;
        }
        const json = await response.json();
        return json as TResponse;
      }

      if (response.status === 401 && !skipAuthRefresh && !REFRESH_SKIP_PATHS.has(cleanPath)) {
        const refreshed = await this.tryRefreshSession();
        if (refreshed) {
          return this.request<TResponse>(path, { ...options, skipAuthRefresh: true });
        }
        unauthorizedHandler?.();
      }

      let errorBody: { error?: string; code?: string; details?: string[] } = {};
      const rawText = await response.text().catch(() => '');
      try {
        const parsed = rawText ? JSON.parse(rawText) : null;
        if (parsed && typeof parsed === 'object') {
          errorBody = parsed as { error?: string; code?: string; details?: string[] };
        } else {
          throw new Error('Non-object JSON error response');
        }
      } catch {
        const trimmed = rawText.trim();
        const plainSnippet = trimmed && !trimmed.startsWith('<') ? trimmed.slice(0, 180) : '';
        if (response.status === 413) {
          errorBody = {
            error: plainSnippet || 'Upload exceeds the server proxy payload limit (HTTP 413)',
            code: 'PAYLOAD_TOO_LARGE',
          };
        } else {
          errorBody = {
            error: plainSnippet || response.statusText || `HTTP ${response.status}`,
            code: 'INTERNAL_ERROR',
          };
        }
      }

      throw ApiError.fromJson(errorBody, response.status);
    } catch (err: unknown) {
      clearTimeout(timeoutId);

      if (err instanceof ApiError) {
        throw err;
      }

      if (err instanceof Error && err.name === 'AbortError') {
        throw ApiError.timeout(`Request to ${path} timed out after ${timeoutMs}ms`);
      }

      const message = err instanceof Error ? err.message : 'Network request failed';
      throw ApiError.networkError(message);
    }
  }

  public get<T>(path: string, options?: RequestOptions): Promise<T> {
    return this.request<T>(path, { ...options, method: 'GET' });
  }

  public post<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T> {
    return this.request<T>(path, {
      ...options,
      method: 'POST',
      body: body instanceof FormData ? body : JSON.stringify(body),
    });
  }

  public put<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T> {
    return this.request<T>(path, {
      ...options,
      method: 'PUT',
      body: JSON.stringify(body),
    });
  }

  public patch<T>(path: string, body?: unknown, options?: RequestOptions): Promise<T> {
    return this.request<T>(path, {
      ...options,
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  }

  public delete<T>(path: string, options?: RequestOptions): Promise<T> {
    return this.request<T>(path, { ...options, method: 'DELETE' });
  }
}

export const apiClient = new ApiClient();
