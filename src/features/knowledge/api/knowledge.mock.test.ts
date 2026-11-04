import { describe, it, expect } from 'vitest';
import { knowledgeMockApi } from './knowledge.mock';

describe('Knowledge Mock API (N1–N6)', () => {
  it('searches knowledge base and returns matching passages (N1)', async () => {
    const res = await knowledgeMockApi.searchKnowledge({
      query: 'What is HbA1c and normal blood sugar level?',
      language: 'en',
      filters: { organization: null, topic: null, year_from: null },
      top_k: 5,
    });

    expect(res.answerable).toBe(true);
    expect(res.results.length).toBeGreaterThan(0);
    expect(res.results[0]).toHaveProperty('chunk_id');
    expect(res.results[0]).toHaveProperty('score');
    expect(res.results[0]).toHaveProperty('source');
  });

  it('returns answerable: false when no reliable passages are found (N1 decline rule)', async () => {
    const res = await knowledgeMockApi.searchKnowledge({
      query: 'Quantum astrophysics black hole event horizon physics',
      language: 'en',
      filters: { organization: null, topic: null, year_from: null },
      top_k: 5,
    });

    expect(res.answerable).toBe(false);
    expect(res.results).toEqual([]);
    expect(res.message).toMatch(/No reliable source found/i);
  });

  it('manages document lifecycle: create, list, and delete (N2, N3, N5)', async () => {
    // N2: create document
    const created = await knowledgeMockApi.createDocument({
      file_url: 'https://example.local/docs/new-guideline.pdf',
      original_filename: 'new-guideline.pdf',
      title: 'Pediatric Asthma Management 2025',
      organization: 'GINA',
      year: 2025,
      topic: 'asthma',
      language: 'en',
      uploaded_by: 'admin_001',
    });

    expect(created.document_id).toMatch(/^kdoc_/);
    expect(created.status).toBe('uploaded');

    // N3: list documents
    const list = await knowledgeMockApi.listDocuments({});
    const found = list.items.find((d) => d.document_id === created.document_id);
    expect(found).toBeDefined();
    expect(found?.title).toBe('Pediatric Asthma Management 2025');

    // N5: delete document
    const deleted = await knowledgeMockApi.deleteDocument(created.document_id);
    expect(deleted.deleted).toBe(true);

    // Verify deletion
    const listAfter = await knowledgeMockApi.listDocuments({});
    expect(listAfter.items.some((d) => d.document_id === created.document_id)).toBe(false);
  });
});
