export type RelevanceLabel = 'high' | 'medium' | 'low';
export type DocumentPipelineStatus =
  | 'uploaded'
  | 'extracting'
  | 'chunking'
  | 'embedding'
  | 'stored'
  | 'failed';

export interface DocumentSource {
  document_id: string;
  title: string;
  organization: string;
  year: number;
  page?: number | null;
  topic: string;
  url?: string | null;
}

export interface PassageItem {
  chunk_id: string;
  text: string;
  score: number;
  relevance_label: RelevanceLabel;
  source: DocumentSource;
}

// N1
export interface KnowledgeSearchFilters {
  organization?: string | null;
  topic?: string | null;
  year_from?: number | null;
}

export interface KnowledgeSearchRequest {
  query: string;
  language: 'ar' | 'en';
  filters: KnowledgeSearchFilters;
  top_k?: number;
}

export interface KnowledgeSearchResponse {
  query: string;
  answerable: boolean;
  message: string | null;
  results: PassageItem[];
  total: number;
}

// N2
export interface CreateDocumentRequest {
  file_url: string;
  original_filename: string;
  title: string;
  organization: string;
  year: number;
  topic: string;
  language: 'ar' | 'en';
  uploaded_by: string;
}

export interface CreateDocumentResponse {
  document_id: string;
  status: 'uploaded';
}

// N3, N4
export interface KnowledgeDocument {
  document_id: string;
  title: string;
  organization: string;
  year: number;
  topic: string;
  language: 'ar' | 'en';
  status: DocumentPipelineStatus;
  chunk_count: number;
  error_message?: string | null;
  uploaded_at: string;
}

export interface ListDocumentsRequest {
  status?: DocumentPipelineStatus | null;
  topic?: string | null;
  limit?: number;
}

export interface ListDocumentsResponse {
  items: KnowledgeDocument[];
  total: number;
}

// N5
export interface DeleteDocumentResponse {
  document_id: string;
  deleted: boolean;
}

// N6
export interface ReingestDocumentResponse {
  document_id: string;
  status: 'uploaded';
}

