import { useMutation } from '@tanstack/react-query';
import { ApiError } from '@/core/api/api-error';
import { executeApiCall } from '@/core/api/mock-runner';
import { gatewayHeaders, gatewayUrl } from './medical-records.gateway';

export interface OpenOriginalRequest {
  document_id: string;
  page_number: number;
}

export interface OpenOriginalResult {
  available: boolean;
}

const OBJECT_URL_LIFETIME_MS = 60_000;

/**
 * Opens the original uploaded file through the authenticated gateway route GET /api/files/{document_id}.
 * The public storage URL is never used: the Supabase bucket is public, so that link would bypass login.
 * The blank tab is opened first, while the click is still fresh, so popup blockers allow it.
 */
async function openFromGateway(request: OpenOriginalRequest): Promise<OpenOriginalResult> {
  const popup = window.open('', '_blank');
  if (!popup) {
    throw new ApiError(400, 'INVALID_INPUT', 'The browser blocked the new tab.');
  }
  popup.opener = null;

  try {
    let response: Response;
    try {
      response = await fetch(gatewayUrl(`/api/files/${encodeURIComponent(request.document_id)}`), {
        headers: gatewayHeaders(),
        credentials: 'include',
      });
    } catch {
      throw new ApiError(503, 'INTERNAL_ERROR', 'The original file could not be reached.');
    }
    if (!response.ok) {
      throw new ApiError(
        response.status,
        response.status === 404 ? 'FILE_NOT_FOUND' : 'INTERNAL_ERROR',
        'The original file could not be opened.'
      );
    }
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    popup.location.href = blob.type === 'application/pdf' ? `${objectUrl}#page=${request.page_number}` : objectUrl;
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), OBJECT_URL_LIFETIME_MS);
    return { available: true };
  } catch (error) {
    popup.close();
    throw error;
  }
}

/**
 * Mock mode keeps the safe placeholder (no file exists). The real gateway call is tied to endpoint F3,
 * so flipping F3 to `real` also enables the original-file viewer.
 */
export function useOpenOriginalDocument() {
  return useMutation({
    mutationFn: (request: OpenOriginalRequest): Promise<OpenOriginalResult> =>
      executeApiCall<OpenOriginalResult>('F3', async () => ({ available: false }), () => openFromGateway(request)),
  });
}
