import { useMutation } from '@tanstack/react-query';
import { executeApiCall } from '@/core/api/mock-runner';

/** Safe placeholder until authenticated original-file access is agreed in the API contract. */
export function useOpenOriginalDocument() {
  return useMutation({
    mutationFn: (request: { document_id: string; page_number: number }): Promise<{ available: false }> => {
      void request;
      return executeApiCall('', async () => ({ available: false }), async () => ({ available: false }));
    },
  });
}
