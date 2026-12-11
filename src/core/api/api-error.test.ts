import { describe, it, expect, vi, afterEach } from 'vitest';
import i18n from '@/core/i18n/i18n';
import { ApiClient } from './api-client';
import { ApiError } from './api-error';
import { getErrorMessage } from './error-messages';
import { executeApiCall } from './mock-runner';
import { useMockSettingsStore } from './mock-settings.store';

describe('ApiError and Error Messages', () => {
  it('creates an ApiError with status, code, and message', () => {
    const error = new ApiError(400, 'INVALID_DATE_RANGE', 'Date to must be after date from');
    expect(error.status).toBe(400);
    expect(error.code).toBe('INVALID_DATE_RANGE');
    expect(error.message).toBe('Date to must be after date from');
    expect(error.name).toBe('ApiError');
  });

  it('maps contract error codes to friendly localized messages', async () => {
    // Test in Arabic
    await i18n.changeLanguage('ar');
    const slotTakenAr = new ApiError(409, 'SLOT_TAKEN', 'Slot taken');
    expect(getErrorMessage(slotTakenAr)).toMatch(/تم حجز هذا الموعد/);

    // Test in English
    await i18n.changeLanguage('en');
    const slotTakenEn = new ApiError(409, 'SLOT_TAKEN', 'Slot taken');
    expect(getErrorMessage(slotTakenEn)).toMatch(/booked by another patient/i);

    const noSourcesError = new ApiError(422, 'NO_SOURCES_FOUND', 'No sources');
    expect(getErrorMessage(noSourcesError)).toMatch(/No reliable.*sources/i);

    const notApprovedError = new ApiError(403, 'CONTENT_NOT_APPROVED', 'Not approved');
    expect(getErrorMessage(notApprovedError)).toMatch(/pending medical doctor review/i);

    // Reset back to Arabic
    await i18n.changeLanguage('ar');
  });

  it('handles standard JS Error instances gracefully', () => {
    const jsError = new Error('Network timeout');
    expect(getErrorMessage(jsError)).toBe('Network timeout');
  });

  it('provides a safe default message for unknown error objects', async () => {
    await i18n.changeLanguage('ar');
    expect(getErrorMessage(null)).toMatch(/حدث خطأ غير معروف/);
    expect(getErrorMessage({ unknown: true })).toMatch(/حدث خطأ غير معروف/);

    await i18n.changeLanguage('en');
    expect(getErrorMessage(null)).toMatch(/unknown error/i);
    expect(getErrorMessage({ unknown: true })).toMatch(/unknown error/i);

    await i18n.changeLanguage('ar');
  });

  it('surfaces specific AI failure reasons (missing key, rate limit, rejected key, offline gateway)', async () => {
    await i18n.changeLanguage('en');
    expect(
      getErrorMessage(new ApiError(503, 'AI_UNAVAILABLE', 'AI provider is not configured (set LLM_API_KEY)'))
    ).toMatch(/AI API key is not set.*LLM_API_KEY/i);

    expect(
      getErrorMessage(
        new ApiError(503, 'AI_UNAVAILABLE', 'Cloud LLM rate limit exceeded (HTTP 429, rate_limit_exceeded)')
      )
    ).toMatch(/rate limit or quota exceeded.*429/i);

    expect(
      getErrorMessage(new ApiError(503, 'AI_UNAVAILABLE', 'Cloud LLM authentication failed (HTTP 401, invalid_api_key)'))
    ).toMatch(/API key rejected or invalid.*401/i);

    expect(getErrorMessage(ApiError.networkError('Failed to fetch'))).toMatch(/Cannot reach the backend gateway/i);

    await i18n.changeLanguage('ar');
    expect(
      getErrorMessage(new ApiError(503, 'AI_UNAVAILABLE', 'AI provider rate limit reached, try again shortly'))
    ).toMatch(/Rate Limit|حد الاستخدام/);
  });

  afterEach(() => vi.restoreAllMocks());

  it('does not silently fall back to mock data when real mode hits a network error', async () => {
    useMockSettingsStore.getState().setEndpointMode('M1', 'real');
    const executeMock = vi.fn().mockResolvedValue({ mocked: true });
    const executeHttp = vi.fn().mockRejectedValue(ApiError.networkError('Failed to fetch'));

    await expect(executeApiCall('M1', executeMock, executeHttp)).rejects.toThrow(/Failed to fetch/);
    expect(executeMock).not.toHaveBeenCalled();
  });

  it('preserves HTTP status on non-JSON proxy errors (413/502) and surfaces storage diagnostics', async () => {
    const client = new ApiClient('http://localhost:8000');
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    fetchSpy.mockResolvedValueOnce(new Response('Request Entity Too Large', { status: 413 }));
    await expect(client.post('/api/files/upload', new FormData())).rejects.toMatchObject({
      status: 413,
      code: 'PAYLOAD_TOO_LARGE',
      message: 'Request Entity Too Large',
    });

    fetchSpy.mockResolvedValueOnce(new Response('<html><body>Bad Gateway</body></html>', { status: 502 }));
    await expect(client.get('/api/health')).rejects.toMatchObject({
      status: 502,
      code: 'INTERNAL_ERROR',
      message: 'HTTP 502',
    });

    await i18n.changeLanguage('en');
    expect(
      getErrorMessage(new ApiError(502, 'STORAGE_UPLOAD_FAILED', 'Supabase Storage upload failed (400: Bucket not found)'))
    ).toMatch(/Cloud storage rejected.*Bucket not found/);
    expect(
      getErrorMessage(new ApiError(502, 'BAD_GATEWAY', 'Upstream request failed'))
    ).toMatch(/backend gateway failed.*Upstream request failed/);
    await i18n.changeLanguage('ar');
  });
});
