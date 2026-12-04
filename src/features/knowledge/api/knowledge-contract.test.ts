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
    const del = vi.spyOn(apiClient, 'delete').mockResolvedValue({});

    const file = new File(['hello'], 'guide.txt', { type: 'text/plain' });
    await knowledgeHttpApi.uploadFile(file);
    expect(post).toHaveBeenCalledWith('/api/files/upload', expect.any(FormData), { timeoutMs: 60000 });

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
