import { useQuery } from '@tanstack/react-query';
import { ApiError } from '@/core/api/api-error';
import { executeApiCall } from '@/core/api/mock-runner';
import { previewKindForMime, type PreviewKind } from '../models/original-preview';
import { gatewayHeaders, gatewayUrl } from './medical-records.gateway';

export type OriginalFile =
  | { available: false }
  | { available: true; blob: Blob; kind: PreviewKind | null };

/**
 * Loads the original file through the authenticated gateway route GET /api/files/{document_id}.
 * A plain <img src> or <iframe src> cannot send the Authorization header, so the file is fetched and shown
 * from a blob URL. Errors carry fixed, non-PHI messages and a network failure is a 503, never status 0
 * (status 0 would make the shared runner fall back to mock data).
 */
export async function fetchOriginalFile(documentId: string, signal?: AbortSignal): Promise<OriginalFile> {
  let response: Response;
  try {
    response = await fetch(gatewayUrl(`/api/files/${encodeURIComponent(documentId)}`), {
      headers: gatewayHeaders(),
      // Sign-in is cookie based; without this a cross-origin gateway (local dev) answers 401.
      credentials: 'include',
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError(503, 'INTERNAL_ERROR', 'The original file could not be reached.');
  }
  if (!response.ok) {
    throw new ApiError(
      response.status,
      response.status === 404 ? 'FILE_NOT_FOUND' : 'INTERNAL_ERROR',
      'The original file could not be loaded.'
    );
  }
  const blob = await response.blob();
  const mimeType = blob.type || response.headers.get('content-type') || '';
  return { available: true, blob, kind: previewKindForMime(mimeType) };
}

/**
 * The file is only requested when `enabled` is true (the person pressed "Show original"), and the result is
 * shared by every result card of the same document. It is dropped from memory a minute after the last card
 * stops using it. Tied to endpoint F3: in mock mode no file exists, so the safe placeholder is returned.
 */
export function useOriginalFile(documentId: string, enabled: boolean) {
  return useQuery<OriginalFile, Error>({
    queryKey: ['medical-records', 'original-file', documentId],
    queryFn: ({ signal }) =>
      executeApiCall<OriginalFile>(
        'F3',
        async () => ({ available: false }),
        () => fetchOriginalFile(documentId, signal)
      ),
    enabled: enabled && Boolean(documentId),
    staleTime: Infinity,
    gcTime: 60_000,
    retry: false,
  });
}
