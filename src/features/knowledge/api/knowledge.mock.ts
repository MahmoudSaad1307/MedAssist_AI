import type { KnowledgeApi } from './knowledge.api';
import type {
  KnowledgeSearchRequest,
  KnowledgeSearchResponse,
  CreateDocumentRequest,
  CreateDocumentResponse,
  UpdateDocumentRequest,
  ListDocumentsRequest,
  ListDocumentsResponse,
  KnowledgeDocument,
  DeleteDocumentResponse,
  ReingestDocumentResponse,
  PassageItem,
  UploadKnowledgeFileResponse,
  KnowledgeAnswerResponse,
} from '../models/knowledge';
import { INITIAL_DOCUMENTS, MOCK_PASSAGES } from '../mocks/knowledge.data';
import { ApiError } from '@/core/api/api-error';

class KnowledgeMockApi implements KnowledgeApi {
  private documents: KnowledgeDocument[] = [...INITIAL_DOCUMENTS];
  private passages: PassageItem[] = [...MOCK_PASSAGES];

  async uploadFile(file: File): Promise<UploadKnowledgeFileResponse> {
    return {
      file_url: `https://example.local/files/uploads/${encodeURIComponent(file.name)}`,
      original_filename: file.name,
      size_bytes: file.size,
    };
  }

  async answerKnowledge(req: KnowledgeSearchRequest): Promise<KnowledgeAnswerResponse> {
    const search = await this.searchKnowledge(req);
    if (!search.answerable || search.results.length === 0) {
      return {
        query: req.query,
        answerable: false,
        answer: null,
        message: search.message,
        citations: [],
        model: null,
        prompt_version: 'answer_v2',
        decline_reason: 'no_passages',
      };
    }
    const top = search.results[0]!;
    return {
      query: req.query,
      answerable: true,
      answer: top.text,
      message: null,
      citations: search.results.map((r) => ({ chunk_id: r.chunk_id, score: r.score, source: r.source })),
      model: 'mock-grounded',
      prompt_version: 'answer_v2',
      decline_reason: null,
    };
  }

  async searchKnowledge(req: KnowledgeSearchRequest): Promise<KnowledgeSearchResponse> {
    if (!req.query || req.query.trim().length === 0) {
      throw new ApiError(400, 'INVALID_INPUT', 'Search query cannot be empty.');
    }

    if (req.language !== 'ar' && req.language !== 'en') {
      throw new ApiError(400, 'UNSUPPORTED_LANGUAGE', 'Language must be "ar" or "en".');
    }

    const q = req.query.toLowerCase().trim();

    // Query filter
    let matches = this.passages.filter((p) => {
      // Language match check
      const isArabicQuery = /[\u0600-\u06FF]/.test(q);
      const isArabicPassage = /[\u0600-\u06FF]/.test(p.text);

      if (isArabicQuery && !isArabicPassage) return false;
      if (!isArabicQuery && isArabicPassage) return false;

      // Filter by organization if specified
      if (
        req.filters.organization &&
        p.source.organization.toLowerCase() !== req.filters.organization.toLowerCase()
      ) {
        return false;
      }

      // Filter by topic if specified
      if (
        req.filters.topic &&
        p.source.topic.toLowerCase() !== req.filters.topic.toLowerCase()
      ) {
        return false;
      }

      // Filter by year if specified
      if (req.filters.year_from && p.source.year < req.filters.year_from) {
        return false;
      }

      // Keyword match
      const words = q.split(/\s+/).filter((w) => w.length > 2);
      if (words.length === 0) return true;

      return words.some(
        (w) =>
          p.text.toLowerCase().includes(w) ||
          p.source.title.toLowerCase().includes(w) ||
          p.source.topic.toLowerCase().includes(w)
      );
    });

    if (req.top_k && req.top_k > 0) {
      matches = matches.slice(0, req.top_k);
    }

    // Rule: answerable:false if no passages found or below cutoff
    if (matches.length === 0) {
      return {
        query: req.query,
        answerable: false,
        message: 'No reliable source found for this question',
        results: [],
        total: 0,
      };
    }

    return {
      query: req.query,
      answerable: true,
      message: null,
      results: matches,
      total: matches.length,
    };
  }

  async createDocument(req: CreateDocumentRequest): Promise<CreateDocumentResponse> {
    const documentId = `kdoc_${String(Date.now()).slice(-4)}`;

    const newDoc: KnowledgeDocument = {
      document_id: documentId,
      title: req.title,
      organization: req.organization,
      year: req.year,
      topic: req.topic,
      language: req.language,
      status: 'uploaded',
      chunk_count: 0,
      error_message: null,
      uploaded_at: new Date().toISOString(),
    };

    this.documents.unshift(newDoc);

    // Simulate pipeline progression for auto-polling demonstration
    this.advancePipeline(documentId);

    return {
      document_id: documentId,
      status: 'uploaded',
    };
  }

  async listDocuments(req: ListDocumentsRequest): Promise<ListDocumentsResponse> {
    let items = [...this.documents];

    if (req.status) {
      items = items.filter((d) => d.status === req.status);
    }

    if (req.topic) {
      items = items.filter((d) => d.topic.toLowerCase() === req.topic!.toLowerCase());
    }

    if (req.limit && req.limit > 0) {
      items = items.slice(0, req.limit);
    }

    return {
      items,
      total: items.length,
    };
  }

  async getDocument(documentId: string): Promise<KnowledgeDocument> {
    const doc = this.documents.find((d) => d.document_id === documentId);
    if (!doc) {
      throw new ApiError(404, 'DOCUMENT_NOT_FOUND', `Document ${documentId} not found.`);
    }
    return { ...doc };
  }

  async updateDocument(req: UpdateDocumentRequest): Promise<KnowledgeDocument> {
    const doc = this.documents.find((d) => d.document_id === req.document_id);
    if (!doc) {
      throw new ApiError(404, 'DOCUMENT_NOT_FOUND', `Document ${req.document_id} not found.`);
    }

    doc.title = req.title;
    doc.organization = req.organization;
    doc.year = req.year;
    doc.topic = req.topic;
    doc.language = req.language;

    this.passages.forEach((passage) => {
      if (passage.source.document_id === req.document_id) {
        passage.source.title = req.title;
        passage.source.organization = req.organization;
        passage.source.year = req.year;
        passage.source.topic = req.topic;
      }
    });

    return { ...doc };
  }

  async deleteDocument(documentId: string): Promise<DeleteDocumentResponse> {
    const idx = this.documents.findIndex((d) => d.document_id === documentId);
    if (idx === -1) {
      throw new ApiError(404, 'DOCUMENT_NOT_FOUND', `Document ${documentId} not found.`);
    }

    this.documents.splice(idx, 1);
    return {
      document_id: documentId,
      deleted: true,
    };
  }

  async reingestDocument(documentId: string): Promise<ReingestDocumentResponse> {
    const doc = this.documents.find((d) => d.document_id === documentId);
    if (!doc) {
      throw new ApiError(404, 'DOCUMENT_NOT_FOUND', `Document ${documentId} not found.`);
    }

    doc.status = 'uploaded';
    doc.error_message = null;
    this.advancePipeline(documentId);

    return {
      document_id: documentId,
      status: 'uploaded',
    };
  }

  private advancePipeline(documentId: string) {
    const stages: KnowledgeDocument['status'][] = [
      'extracting',
      'chunking',
      'embedding',
      'stored',
    ];

    stages.forEach((stage, index) => {
      setTimeout(() => {
        const target = this.documents.find((d) => d.document_id === documentId);
        if (target && target.status !== 'failed') {
          target.status = stage;
          if (stage === 'stored') {
            target.chunk_count = Math.floor(Math.random() * 80) + 40;
          }
        }
      }, (index + 1) * 2000);
    });
  }
}

export const knowledgeMockApi = new KnowledgeMockApi();

