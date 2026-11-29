import { env } from '@/core/config/env';
import { ApiError } from './api-error';

export interface RequestOptions extends RequestInit {
  params?: Record<string, string | number | boolean | null | undefined>;
  timeoutMs?: number;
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
    const url = new URL(`${this.baseUrl}${cleanPath}`, window.location.origin);

    if (params) {
      Object.entries(params).forEach(([key, val]) => {
        if (val !== undefined && val !== null) {
          url.searchParams.set(key, String(val));
        }
      });
    }

    return url.toString();
  }

  /**
   * Main fetch method with interceptors, timeout handling, and ApiError conversion
   */
  public async request<TResponse>(path: string, options: RequestOptions = {}): Promise<TResponse> {
    const { params, timeoutMs = this.defaultTimeoutMs, headers, ...customConfig } = options;
    const url = this.buildUrl(path, params);

    // Timeout controller
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    // Request headers with mandatory Gateway Authentication Key
    const reqHeaders = new Headers(headers);
    if (!reqHeaders.has('Content-Type') && !(customConfig.body instanceof FormData)) {
      reqHeaders.set('Content-Type', 'application/json');
    }
    if (env.apiKey) {
      reqHeaders.set('X-MedAssist-Key', env.apiKey);
    }
    try {
      const token = localStorage.getItem('medassist_auth_token');
      if (token && !reqHeaders.has('Authorization')) {
        reqHeaders.set('Authorization', `Bearer ${token}`);
      }
    } catch {
      // ignore storage access errors
    }

    try {
      const response = await fetch(url, {
        ...customConfig,
        headers: reqHeaders,
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      // Handle successful status codes (200, 201, 202)
      if (response.ok) {
        if (response.status === 204) {
          return {} as TResponse;
        }
        const json = await response.json();
        return json as TResponse;
      }

      // Handle contract error shapes: { "error": "...", "code": "...", "details": [] }
      let errorBody: { error?: string; code?: string; details?: string[] } = {};
      try {
        errorBody = await response.json();
      } catch {
        errorBody = {
          error: response.statusText || 'Unknown Server Response',
          code: 'INTERNAL_ERROR',
        };
      }

      throw ApiError.fromJson(errorBody, response.status);
    } catch (err: unknown) {
      clearTimeout(timeoutId);

      // Already an ApiError
      if (err instanceof ApiError) {
        throw err;
      }

      // Timeout abort
      if (err instanceof Error && err.name === 'AbortError') {
        throw ApiError.timeout(`Request to ${path} timed out after ${timeoutMs}ms`);
      }

      // Network or connection failure
      const message = err instanceof Error ? err.message : 'Network request failed';
      throw ApiError.networkError(message);
    }
  }

  // Convenience methods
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

  public delete<T>(path: string, options?: RequestOptions): Promise<T> {
    return this.request<T>(path, { ...options, method: 'DELETE' });
  }
}

// Global singleton instance
export const apiClient = new ApiClient();

