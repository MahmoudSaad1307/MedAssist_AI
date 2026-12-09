import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from '@/core/api/api-client';
import { uploadDocumentWithProgress } from './medical-records.gateway';

describe('uploadDocumentWithProgress direct signed upload lifecycle', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('uses signed Supabase URL without credentials for supabase storage backend', async () => {
    const file = new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], 'lab_panel.pdf', {
      type: 'application/pdf',
    });

    const postSpy = vi
      .spyOn(apiClient, 'post')
      .mockResolvedValueOnce({
        document_id: 'docm_supa_1',
        object_path: 'documents/pat_a/docm_supa_1/lab_panel.pdf',
        storage_backend: 'supabase',
        upload_url: 'https://proj.supabase.co/storage/v1/object/upload/sign/medassist-phi/doc',
        headers: { 'Content-Type': 'application/pdf' },
      })
      .mockResolvedValueOnce({
        document_id: 'docm_supa_1',
        patient_id: 'pat_a',
        file_name: 'lab_panel.pdf',
        file_size_bytes: 4,
        category: 'laboratory',
        status: 'processing',
        uploaded_at: '2026-12-05T12:00:00+02:00',
        page_count: null,
        error_message: null,
      });

    const openMock = vi.fn();
    const setHeaderMock = vi.fn();
    let capturedWithCredentials: boolean | undefined;

    class MockXhr {
      withCredentials = true;
      timeout = 0;
      status = 200;
      statusText = 'OK';
      responseText = '';
      upload: { onprogress?: (ev: ProgressEvent) => void } = {};
      onload?: () => void;
      onerror?: () => void;
      ontimeout?: () => void;
      onabort?: () => void;

      open(method: string, url: string) {
        openMock(method, url);
      }
      setRequestHeader(k: string, v: string) {
        setHeaderMock(k, v);
      }
      send() {
        capturedWithCredentials = this.withCredentials;
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal('XMLHttpRequest', MockXhr);

    const progress: number[] = [];
    const res = (await uploadDocumentWithProgress({
      patient_id: 'pat_a',
      file,
      category: 'laboratory',
      on_progress: (pct) => progress.push(pct),
    })) as { document_id: string };

    expect(res.document_id).toBe('docm_supa_1');
    expect(postSpy).toHaveBeenNthCalledWith(
      1,
      '/api/uploads/init',
      {
        patient_id: 'pat_a',
        file_name: 'lab_panel.pdf',
        content_type: 'application/pdf',
        file_size_bytes: 4,
        category: 'laboratory',
      },
      expect.any(Object)
    );
    expect(openMock).toHaveBeenCalledWith(
      'PUT',
      'https://proj.supabase.co/storage/v1/object/upload/sign/medassist-phi/doc'
    );
    expect(capturedWithCredentials).toBe(false);
    expect(setHeaderMock).not.toHaveBeenCalledWith('X-CSRF-Token', expect.anything());
    expect(postSpy).toHaveBeenNthCalledWith(
      2,
      '/api/uploads/complete',
      { document_id: 'docm_supa_1' },
      expect.any(Object)
    );
    expect(progress[progress.length - 1]).toBe(100);
  });
});
