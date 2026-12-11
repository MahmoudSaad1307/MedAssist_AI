import i18n from '@/core/i18n/i18n';
import { ApiError } from './api-error';

/**
 * Fallback English messages in case a translation key is missing.
 * All codes match contract Section 2.4 and endpoint-specific tables.
 */
export const CONTRACT_ERROR_FALLBACKS: Record<string, string> = {
  INVALID_INPUT: 'The information provided was incomplete or invalid. Please check your entries.',
  UNAUTHORIZED: 'Your session or API key is not authorized. Please check credentials.',
  INTERNAL_ERROR: 'An unexpected system error occurred. Please try again in a few moments.',
  AI_INVALID_OUTPUT: 'The medical AI model produced an unexpected response format.',
  AI_UNAVAILABLE: 'The medical AI service is temporarily unavailable. Please try again shortly.',
  TIMEOUT: 'The request took too long to complete. Please check your connection and retry.',

  // Appointments (M1–M6)
  INTENT_NOT_UNDERSTOOD: "We couldn't clearly identify a date or time from your request. Please try rephrasing or picking manually.",
  INVALID_DATE_RANGE: 'The chosen date range is invalid or exceeds the maximum of 14 days.',
  DOCTOR_NOT_FOUND: 'The selected doctor was not found in our records.',
  PATIENT_NOT_FOUND: 'The patient record could not be found.',
  SLOT_NOT_FOUND: 'The requested appointment slot does not exist.',
  SLOT_TAKEN: 'This time slot was just booked by another patient. Please select another slot.',
  APPOINTMENT_NOT_FOUND: 'The appointment could not be found.',
  ALREADY_CANCELLED: 'This appointment has already been cancelled.',
  APPOINTMENT_NOT_EDITABLE: 'This appointment is in the past or completed and cannot be modified.',

  // Reminders (M7–M10)
  REMINDER_NOT_FOUND: 'The requested reminder was not found.',
  REMINDER_ALREADY_HANDLED: 'This reminder has already been acknowledged or dismissed.',

  // Follow-ups (M11–M13)
  FOLLOWUP_NOT_FOUND: 'This follow-up check-in was not found.',
  FOLLOWUP_EXPIRED: 'This follow-up check-in has expired.',
  FOLLOWUP_ALREADY_ANSWERED: 'You have already submitted your answers for this follow-up.',

  // Knowledge (N1–N6)
  UNSUPPORTED_LANGUAGE: 'The requested language is not supported. Only English and Arabic are available.',
  UNSUPPORTED_FILE_TYPE: 'Unsupported file format. Please upload PDF, DOCX, or TXT files.',
  FILE_NOT_FOUND: 'The uploaded file could not be accessed from the gateway.',
  DOCUMENT_NOT_FOUND: 'The guideline document was not found.',
  DOCUMENT_IN_USE: 'This guideline cannot be deleted because published educational materials cite it.',
  DUPLICATE_DOCUMENT: 'This exact document file has already been uploaded to the knowledge base.',
  PAYLOAD_TOO_LARGE: 'The uploaded file exceeds the server payload size limit.',
  STORAGE_UPLOAD_FAILED: 'Cloud storage rejected the file upload. Please try again.',
  BAD_GATEWAY: 'The backend gateway failed to respond in time. Please try again.',

  // Education (N7–N10)
  CONTENT_NOT_FOUND: 'The educational article could not be found.',
  CONTENT_NOT_APPROVED: 'This educational content is pending doctor review and is not yet available for patients.',
  NO_SOURCES_FOUND: 'No reliable clinical sources were found for this topic. Per medical policy, ungrounded content is never generated.',

  // Approvals & Shared Services (S1, S4, S6)
  ENTITY_NOT_FOUND: 'The item submitted for review was not found.',
  ALREADY_REVIEWED: 'This item has already been reviewed by a doctor.',
  TEXT_TOO_LONG: 'The text exceeds the character limit for speech generation.',
  TTS_UNAVAILABLE: 'Speech synthesis service is temporarily unavailable.',
  AUDIO_NOT_FOUND: 'The audio recording could not be found for transcription.',
  TRANSCRIPTION_FAILED: 'Could not transcribe the voice recording.',
  STT_UNAVAILABLE: 'Speech transcription service is temporarily unavailable.',
  UNKNOWN_ERROR: 'An error occurred while processing your request. Please try again.',
};

const AI_DIAGNOSTIC_CODES = new Set([
  'AI_UNAVAILABLE',
  'AI_INVALID_OUTPUT',
  'TTS_UNAVAILABLE',
  'STT_UNAVAILABLE',
  'INTERNAL_ERROR',
]);

const SERVICE_DIAGNOSTIC_CODES = new Set([
  'AI_UNAVAILABLE',
  'AI_INVALID_OUTPUT',
  'TTS_UNAVAILABLE',
  'STT_UNAVAILABLE',
  'STORAGE_UPLOAD_FAILED',
  'PAYLOAD_TOO_LARGE',
  'BAD_GATEWAY',
  'TIMEOUT',
  'INTERNAL_ERROR',
]);

const GENERIC_AI_MESSAGES = new Set([
  'ai service is unavailable',
  'ai is down',
  'unknown api error',
  'unexpected failure',
]);

function describeAiFailureReason(rawMessage: string, isAr: boolean): string | null {
  const lower = rawMessage.toLowerCase();
  if (lower.includes('not configured') || lower.includes('not set')) {
    return isAr
      ? `مفتاح الـ AI غير مُعرّف: ${rawMessage}`
      : `AI API key is not set: ${rawMessage}`;
  }
  if (
    lower.includes('rate limit') ||
    lower.includes('429') ||
    lower.includes('quota') ||
    lower.includes('exceeded')
  ) {
    return isAr
      ? `تم تجاوز حد الاستخدام (Rate Limit / Quota): ${rawMessage}`
      : `AI rate limit or quota exceeded: ${rawMessage}`;
  }
  if (
    lower.includes('rejected') ||
    lower.includes('authentication failed') ||
    lower.includes('invalid_api_key') ||
    lower.includes('401') ||
    lower.includes('403')
  ) {
    return isAr
      ? `تم رفض مفتاح الـ AI (غير صالح أو منتهي): ${rawMessage}`
      : `AI API key rejected or invalid: ${rawMessage}`;
  }
  if (lower.includes('not found') || lower.includes('404') || lower.includes('model_name')) {
    return isAr
      ? `نموذج الـ AI المطلوب غير موجود: ${rawMessage}`
      : `Configured AI model not found: ${rawMessage}`;
  }
  return null;
}

/**
 * Returns a human-friendly, translated error message for any error.
 * Preserves actionable backend AI diagnostics (missing key, rate limit, rejected key,
 * unreachable gateway) instead of hiding them behind a generic fallback string.
 */
export function getErrorMessage(error: unknown): string {
  const isAr = i18n.language === 'ar';

  if (error instanceof ApiError) {
    if (error.status === 0) {
      const detail = error.message?.trim();
      const base = isAr
        ? 'تعذر الاتصال بخادم الباك إند (Gateway غير متصل أو لا يرد). تأكد من تشغيل الخادم.'
        : 'Cannot reach the backend gateway (server offline or connection refused). Ensure the backend is running.';
      return detail && !detail.toLowerCase().startsWith('network connection failed')
        ? `${base} (${detail})`
        : base;
    }

    const rawMsg = error.message?.trim() || '';
    if (AI_DIAGNOSTIC_CODES.has(error.code) && rawMsg) {
      const specific = describeAiFailureReason(rawMsg, isAr);
      if (specific) {
        return specific;
      }
    }

    // Check if i18n has a translated string for this error code
    const translated = i18n.t(`errors:${error.code}`, {
      defaultValue: CONTRACT_ERROR_FALLBACKS[error.code] || rawMsg || CONTRACT_ERROR_FALLBACKS.UNKNOWN_ERROR,
    });

    if (
      SERVICE_DIAGNOSTIC_CODES.has(error.code) &&
      rawMsg &&
      !GENERIC_AI_MESSAGES.has(rawMsg.toLowerCase()) &&
      rawMsg !== CONTRACT_ERROR_FALLBACKS[error.code] &&
      rawMsg !== translated
    ) {
      return `${translated} (${rawMsg})`;
    }

    return translated;
  }

  if (error instanceof Error) {
    // If it's a DOMException or TypeError from fetch abort/timeout
    if (error.name === 'AbortError') {
      return i18n.t('errors:TIMEOUT', { defaultValue: CONTRACT_ERROR_FALLBACKS.TIMEOUT });
    }
    // Return friendly generic message if not ApiError
    return error.message || i18n.t('errors:UNKNOWN_ERROR', { defaultValue: CONTRACT_ERROR_FALLBACKS.UNKNOWN_ERROR });
  }

  return i18n.t('errors:UNKNOWN_ERROR', { defaultValue: CONTRACT_ERROR_FALLBACKS.UNKNOWN_ERROR });
}

