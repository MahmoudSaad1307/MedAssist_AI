import { describe, it, expect } from 'vitest';
import i18n from '@/core/i18n/i18n';
import { ApiError } from './api-error';
import { getErrorMessage } from './error-messages';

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
});
