import { useEffect, useState } from 'react';
import { env } from '@/core/config/env';

/**
 * Rewrites legacy /audio/<file> paths into authenticated /api/audio/<file> endpoints.
 */
export function resolveAudioEndpoint(src: string | null | undefined): string {
  if (!src) return '';
  const trimmed = src.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/audio/')) {
    return `${env.apiBaseUrl}/api/audio/${trimmed.slice('/audio/'.length)}`;
  }
  if (trimmed.startsWith('/api/')) {
    return `${env.apiBaseUrl}${trimmed}`;
  }
  return trimmed;
}

export function isApiAudioPath(url: string): boolean {
  if (!url) return false;
  if (url.startsWith('/api/')) return true;
  if (env.apiBaseUrl && url.startsWith(`${env.apiBaseUrl}/api/`)) return true;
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
} {
  const endpoint = resolveAudioEndpoint(src);
  const needsAuthFetch = isApiAudioPath(endpoint);
  const [blobUrl, setBlobUrl] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(needsAuthFetch);
  const [error, setError] = useState<boolean>(false);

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

    fetch(endpoint, {
      credentials: 'include',
      signal: controller.signal,
    })
      .then((res) => {
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        return res.blob();
      })
      .then((blob) => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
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
  }, [endpoint, needsAuthFetch]);

  return {
    resolvedSrc: needsAuthFetch ? blobUrl : endpoint,
    loading,
    error,
  };
}
