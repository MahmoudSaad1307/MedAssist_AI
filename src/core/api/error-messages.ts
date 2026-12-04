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

/**
 * Returns a human-friendly, translated error message for any error.
 * Translates the code via i18n ("errors.<CODE>") or falls back gracefully.
 * Never displays raw HTTP/database dumps or technical stack traces.
 */
export function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    // Check if i18n has a translated string for this error code
    const translated = i18n.t(`errors:${error.code}`, {
      defaultValue: CONTRACT_ERROR_FALLBACKS[error.code] || error.message || CONTRACT_ERROR_FALLBACKS.UNKNOWN_ERROR,
    });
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

