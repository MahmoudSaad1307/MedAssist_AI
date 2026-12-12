import { useEffect, useState } from 'react';
import { env } from '@/core/config/env';
import { getActiveSandboxHeaders, getCsrfTokenFromCookie } from '@/core/api/api-client';

function getNormalizedApiBase(): string {
  return env.apiBaseUrl.replace(/\/+$/, '');
}

/**
 * Rewrites legacy /audio/<file>, relative /api/audio/<file>, and cross-origin gateway
 * https://<gateway>/api/audio/<file> URLs onto the active API base (e.g. Vercel's /api proxy).
 */
export function resolveAudioEndpoint(src: string | null | undefined): string {
  if (!src) return '';
  const trimmed = src.trim();
  if (!trimmed) return '';
  const base = getNormalizedApiBase();
  if (trimmed.startsWith('/audio/')) {
    return `${base}/api/audio/${trimmed.slice('/audio/'.length)}`;
  }
  if (trimmed.startsWith('/api/')) {
    return `${base}${trimmed}`;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.pathname.startsWith('/api/audio/')) {
        return `${base}${parsed.pathname}${parsed.search}`;
      }
    } catch {
      return trimmed;
    }
  }
  return trimmed;
}

export function isApiAudioPath(url: string): boolean {
  if (!url) return false;
  const base = getNormalizedApiBase();
  if (url.startsWith('/api/')) return true;
  if (base && url.startsWith(`${base}/api/`)) return true;
  if (/^https?:\/\//i.test(url)) {
    try {
      return new URL(url).pathname.startsWith('/api/audio/');
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * Fetches protected `/api/audio/*` resources using HttpOnly cookies (`credentials: 'include'`)
 * and exposes an ephemeral `blob:` URL safe for `<audio src={...}>`.
 */
export function useAuthenticatedAudioSrc(src: string | null | undefined): {
  resolvedSrc: string;
  loading: boolean;
  error: boolean;
  retry: () => void;
} {
  const endpoint = resolveAudioEndpoint(src);
  const needsAuthFetch = isApiAudioPath(endpoint);
  const [blobUrl, setBlobUrl] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(needsAuthFetch);
  const [error, setError] = useState<boolean>(false);
  const [attempt, setAttempt] = useState<number>(0);

  const retry = () => setAttempt((prev) => prev + 1);

  useEffect(() => {
    setError(false);

    if (!endpoint) {
      setBlobUrl('');
      setLoading(false);
      return;
    }

    if (!needsAuthFetch) {
      setBlobUrl(endpoint);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    let objectUrl: string | null = null;
    setLoading(true);

    const fetchAudio = () =>
      fetch(endpoint, {
        credentials: 'include',
        headers: getActiveSandboxHeaders(),
        signal: controller.signal,
      });

    fetchAudio()
      .then(async (res) => {
        if (res.status === 401) {
          const csrf = getCsrfTokenFromCookie();
          const refreshHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
          if (csrf) refreshHeaders['X-CSRF-Token'] = csrf;
          const refreshed = await fetch(`${getNormalizedApiBase()}/api/auth/refresh`, {
            method: 'POST',
            headers: refreshHeaders,
            credentials: 'include',
            signal: controller.signal,
          });
          if (refreshed.ok) {
            return fetchAudio();
          }
        }
        return res;
      })
      .then((res) => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        return res.blob();
      })
      .then((rawBlob) => {
        if (controller.signal.aborted) return;
        const normalizedBlob =
          endpoint.toLowerCase().includes('.wav') && (!rawBlob.type || rawBlob.type === 'application/octet-stream')
            ? new Blob([rawBlob], { type: 'audio/wav' })
            : rawBlob;
        objectUrl = URL.createObjectURL(normalizedBlob);
        setBlobUrl(objectUrl);
        setLoading(false);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setBlobUrl('');
        setLoading(false);
        setError(true);
      });

    return () => {
      controller.abort();
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [endpoint, needsAuthFetch, attempt]);

  return {
    resolvedSrc: needsAuthFetch ? blobUrl : endpoint,
    loading,
    error,
    retry,
  };
}
