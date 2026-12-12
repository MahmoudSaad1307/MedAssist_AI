import { describe, it, expect, vi, afterEach } from 'vitest';
import { env } from '@/core/config/env';
import { resolveAudioEndpoint, isApiAudioPath } from './authenticated-audio';

describe('authenticated-audio URL resolution', () => {
  const originalBase = env.apiBaseUrl;

  afterEach(() => {
    vi.restoreAllMocks();
    (env as { apiBaseUrl: string }).apiBaseUrl = originalBase;
  });

  it('rewrites cross-origin Render /api/audio URLs onto the same-origin proxy on Vercel', () => {
    (env as { apiBaseUrl: string }).apiBaseUrl = '/';

    const resolved = resolveAudioEndpoint(
      'https://medassist-ai-r6es.onrender.com/api/audio/readaloud_pat_002_en_0739c84d26.wav'
    );
    expect(resolved).toBe('/api/audio/readaloud_pat_002_en_0739c84d26.wav');
    expect(isApiAudioPath(resolved)).toBe(true);
  });

  it('normalizes trailing slashes for legacy /audio/ paths', () => {
    (env as { apiBaseUrl: string }).apiBaseUrl = '/';
    expect(resolveAudioEndpoint('/audio/briefing_doc_003_ar.wav')).toBe(
      '/api/audio/briefing_doc_003_ar.wav'
    );
  });

  it('rewrites gateway audio URLs to local apiBaseUrl during local dev', () => {
    (env as { apiBaseUrl: string }).apiBaseUrl = 'http://localhost:8000';
    const resolved = resolveAudioEndpoint(
      'https://medassist-ai-r6es.onrender.com/api/audio/tts_abc123.wav'
    );
    expect(resolved).toBe('http://localhost:8000/api/audio/tts_abc123.wav');
    expect(isApiAudioPath(resolved)).toBe(true);
  });

  it('leaves non-gateway external media URLs untouched', () => {
    (env as { apiBaseUrl: string }).apiBaseUrl = '';
    const external = 'https://example.supabase.co/storage/v1/object/public/medassist-files/audio/clip.mp3';
    expect(resolveAudioEndpoint(external)).toBe(external);
    expect(isApiAudioPath(external)).toBe(false);
  });
});
