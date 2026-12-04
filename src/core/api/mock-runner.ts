import { useDevStore } from '@/dev/dev-store';
import { defaultEndpointsConfig } from './endpoints.config';
import { ApiError } from './api-error';
import { CONTRACT_ERROR_FALLBACKS } from './error-messages';

// Maps error code to HTTP status code per contract section 2.4 and endpoint tables
const ERROR_CODE_TO_STATUS: Record<string, number> = {
  INVALID_INPUT: 400,
  UNAUTHORIZED: 401,
  CONTENT_NOT_APPROVED: 403,
  DOCTOR_NOT_FOUND: 404,
  PATIENT_NOT_FOUND: 404,
  SLOT_NOT_FOUND: 404,
  APPOINTMENT_NOT_FOUND: 404,
  REMINDER_NOT_FOUND: 404,
  FOLLOWUP_NOT_FOUND: 404,
  DOCUMENT_NOT_FOUND: 404,
  FILE_NOT_FOUND: 404,
  CONTENT_NOT_FOUND: 404,
  ENTITY_NOT_FOUND: 404,
  AUDIO_NOT_FOUND: 404,
  SLOT_TAKEN: 409,
  ALREADY_CANCELLED: 409,
  APPOINTMENT_NOT_EDITABLE: 409,
  REMINDER_ALREADY_HANDLED: 409,
  FOLLOWUP_EXPIRED: 409,
  FOLLOWUP_ALREADY_ANSWERED: 409,
  DOCUMENT_IN_USE: 409,
  DUPLICATE_DOCUMENT: 409,
  ALREADY_REVIEWED: 409,
  INTENT_NOT_UNDERSTOOD: 422,
  NO_SOURCES_FOUND: 422,
  INTERNAL_ERROR: 500,
  AI_INVALID_OUTPUT: 502,
  TRANSCRIPTION_FAILED: 502,
  AI_UNAVAILABLE: 503,
  TTS_UNAVAILABLE: 503,
  STT_UNAVAILABLE: 503,
  TIMEOUT: 504,
  INVALID_DATE_RANGE: 400,
  UNSUPPORTED_LANGUAGE: 400,
  UNSUPPORTED_FILE_TYPE: 400,
  TEXT_TOO_LONG: 400,
};

/**
 * Simulates network latency based on the dev panel slider or given milliseconds
 */
export async function simulateLatency(ms?: number): Promise<void> {
  const storeLatency = useDevStore.getState().latencyMs;
  const delay = ms !== undefined ? ms : storeLatency;

  // Add subtle jitter (±50ms) for realistic feel when delay > 100ms
  const jitter = delay > 100 ? (Math.random() * 100 - 50) : 0;
  const actualDelay = Math.max(0, Math.round(delay + jitter));

  await new Promise((resolve) => setTimeout(resolve, actualDelay));
}

/**
 * Checks if the developer has forced an error code in the Dev Panel
 */
export function checkForcedError(): void {
  const forcedCode = useDevStore.getState().forcedErrorCode;
  if (forcedCode) {
    const status = ERROR_CODE_TO_STATUS[forcedCode] || 400;
    const message = CONTRACT_ERROR_FALLBACKS[forcedCode] || `Forced simulated error: ${forcedCode}`;
    throw new ApiError(status, forcedCode, message);
  }
}

/**
 * Dispatches an endpoint call to either mock implementation or real HTTP
 * based on endpoints.config.ts and dev panel overrides.
 */
export async function executeApiCall<TResponse>(
  endpointId: string,
  executeMock: () => Promise<TResponse> | TResponse,
  executeHttp: () => Promise<TResponse>
): Promise<TResponse> {
  // Determine if this endpoint is running in 'mock' or 'real' mode
  const devModes = useDevStore.getState().endpointModes;
  const mode = devModes[endpointId] || defaultEndpointsConfig[endpointId]?.mode || 'mock';

  if (mode === 'real') {
    checkForcedError();
    try {
      // Call the real gateway endpoint
      return await executeHttp();
    } catch (err) {
      // If gateway is offline (status === 0 network failure), seamlessly fall back to mock
      if (err instanceof ApiError && err.status === 0) {
        return await executeMock();
      }
      throw err;
    }
  }

  // Running mock mode:
  await simulateLatency();
  checkForcedError();
  return await executeMock();
}

