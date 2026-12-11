import { describe, it, expect, vi, afterEach } from 'vitest';
import { apiClient } from '@/core/api/api-client';
import { knowledgeHttpApi } from './knowledge.http';
import { educationHttpApi } from '@/features/education/api/education.http';
import { getErrorMessage } from '@/core/api/error-messages';
import { ApiError } from '@/core/api/api-error';

describe('Knowledge & Education HTTP contracts (N1–N10, X1)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('calls the exact gateway paths and HTTP methods for N1–N6, X1, and file upload', async () => {
    const get = vi.spyOn(apiClient, 'get').mockResolvedValue({});
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue({});
    const patch = vi.spyOn(apiClient, 'patch').mockResolvedValue({});
    const del = vi.spyOn(apiClient, 'delete').mockResolvedValue({});

    const file = new File(['hello'], 'guide.txt', { type: 'text/plain' });
    post.mockResolvedValueOnce({ storage_backend: 'local', file_url: 'http://localhost:8000/api/files/raw/knowledge/uploads/guide.txt' });
    post.mockResolvedValueOnce({ file_url: 'http://localhost:8000/api/files/raw/knowledge/uploads/guide.txt', original_filename: 'guide.txt', size_bytes: 5 });
    await knowledgeHttpApi.uploadFile(file);
    expect(post).toHaveBeenCalledWith('/api/knowledge/uploads/init', {
      file_name: 'guide.txt',
      content_type: 'text/plain',
      file_size_bytes: 5,
    });
    expect(post).toHaveBeenCalledWith('/api/files/upload', expect.any(FormData), { timeoutMs: 60000 });

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 200 }));
    post.mockResolvedValueOnce({
      storage_backend: 'supabase',
      upload_url: 'https://proj.supabase.co/storage/v1/object/upload/sign/medassist-files/knowledge/uploads/big.pdf?token=t',
      method: 'PUT',
      headers: { 'Content-Type': 'application/pdf' },
      file_url: 'https://gw.example.com/api/files/raw/knowledge/uploads/big.pdf',
      original_filename: 'big.pdf',
    });
    const bigPdf = new File(['%PDF-1.4'], 'big.pdf', { type: 'application/pdf' });
    const supaUploaded = await knowledgeHttpApi.uploadFile(bigPdf);
    expect(fetchSpy).toHaveBeenCalledWith(
      'https://proj.supabase.co/storage/v1/object/upload/sign/medassist-files/knowledge/uploads/big.pdf?token=t',
      expect.objectContaining({
        method: 'PUT',
        headers: { 'Content-Type': 'application/pdf' },
        body: bigPdf,
      })
    );
    expect(supaUploaded).toEqual({
      file_url: 'https://gw.example.com/api/files/raw/knowledge/uploads/big.pdf',
      original_filename: 'big.pdf',
      size_bytes: 8,
    });

    await knowledgeHttpApi.searchKnowledge({ query: 'HbA1c', language: 'en', filters: {}, top_k: 5 });
    expect(post).toHaveBeenCalledWith(
      '/api/knowledge/search',
      { query: 'HbA1c', language: 'en', filters: {}, top_k: 5 },
      { timeoutMs: 30000 }
    );

    await knowledgeHttpApi.answerKnowledge({ query: 'HbA1c', language: 'en', filters: {}, top_k: 5 });
    expect(post).toHaveBeenCalledWith(
      '/api/knowledge/answer',
      { query: 'HbA1c', language: 'en', filters: {}, top_k: 5 },
      { timeoutMs: 60000 }
    );

    await knowledgeHttpApi.getDocument('kdoc_0001');
    expect(get).toHaveBeenCalledWith('/api/knowledge/documents/kdoc_0001');

    await knowledgeHttpApi.updateDocument({
      document_id: 'kdoc_0001',
      title: 'Updated Title',
      organization: 'WHO',
      year: 2016,
      topic: 'diabetes',
      language: 'en',
    });
    expect(patch).toHaveBeenCalledWith('/api/knowledge/documents/kdoc_0001', {
      title: 'Updated Title',
      organization: 'WHO',
      year: 2016,
      topic: 'diabetes',
      language: 'en',
    });

    await knowledgeHttpApi.deleteDocument('kdoc_0001');
    expect(del).toHaveBeenCalledWith('/api/knowledge/documents/kdoc_0001');

    await knowledgeHttpApi.reingestDocument('kdoc_0001');
    expect(post).toHaveBeenCalledWith('/api/knowledge/documents/kdoc_0001/reingest');
  });

  it('uses GET /api/education/:id?audience=... for N8 and extended timeout for N9', async () => {
    const get = vi.spyOn(apiClient, 'get').mockResolvedValue({});
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue({});

    await educationHttpApi.getContent({ content_id: 'edu_0001', audience: 'patient' });
    expect(get).toHaveBeenCalledWith('/api/education/edu_0001', { params: { audience: 'patient' } });

    await educationHttpApi.generateContent({ topic: 'diabetes', languages: ['en', 'ar'], requested_by: 'doc_003' });
    expect(post).toHaveBeenCalledWith(
      '/api/education/generate',
      { topic: 'diabetes', languages: ['en', 'ar'], requested_by: 'doc_003' },
      { timeoutMs: 90000 }
    );
  });

  it('maps DUPLICATE_DOCUMENT to a friendly error message', () => {
    const msg = getErrorMessage(new ApiError(409, 'DUPLICATE_DOCUMENT', 'Duplicate'));
    expect(msg.length).toBeGreaterThan(5);
    expect(msg).not.toContain('UNKNOWN_ERROR');
  });
});
