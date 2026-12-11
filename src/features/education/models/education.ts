// Education feature types — mirrors api-contract.md N7–N10, S4

import type { DocumentSource } from '@/features/knowledge/models/knowledge';

export type ReviewStatus = 'pending' | 'approved' | 'rejected';
export type Audience = 'patient' | 'doctor';
export type ContentLanguage = 'ar' | 'en';

/** N7 list item */
export interface EducationContentSummary {
  content_id: string;
  topic: string;
  language: ContentLanguage;
  title: string;
  review_status: ReviewStatus;
  updated_at: string;
}

/** N8 full item */
export interface EducationContent {
  content_id: string;
  topic: string;
  language: ContentLanguage;
  title: string;
  /** Plain-language text written only from cited sources. NOT AI-generated label. */
  text: string;
  caption: string | null;
  image: { url: string; alt_text: string } | null;
  audio: { url: string | null; transcript: string };
  sources: DocumentSource[];
  review_status: ReviewStatus;
  reviewed_by: string | null;
  reviewed_at: string | null;
  translations: { language: ContentLanguage; content_id: string }[];
  audio_status?: 'ready' | 'generating' | 'failed' | 'missing';
  media_error?: string | null;
  updated_at: string;
}

/** N7 request */
export interface ListContentRequest {
  audience: Audience;
  topic: string | null;
  language: ContentLanguage | null;
}

/** N7 response */
export interface ListContentResponse {
  items: EducationContentSummary[];
  total: number;
}

/** N8 request */
export interface GetContentRequest {
  content_id: string;
  audience: Audience;
}

/** N9 request */
export interface GenerateContentRequest {
  topic: string;
  languages: ContentLanguage[];
  requested_by: string;
}

/** N9 response item */
export interface GeneratedContentItem {
  content_id: string;
  language: ContentLanguage;
  review_status: ReviewStatus;
  image_url?: string | null;
  audio_url?: string | null;
  source?: 'ai' | 'fallback';
  safety_flags?: string[];
}

export interface RegenerateMediaResponse {
  content_id: string;
  image_url: string | null;
  audio_url: string | null;
  warnings: string[];
}

/** N9 response */
export interface GenerateContentResponse {
  items: GeneratedContentItem[];
  warnings?: string[];
}

/** N10 source passage (embeds PassageItem inline) */
export interface PendingSourcePassage {
  chunk_id: string;
  text: string;
  source: DocumentSource;
}

/** N10 safety flag */
export interface EducationSafetyFlag {
  type: string;
  severity: string;
  text: string;
}

/** N10 list item */
export interface PendingReviewItem {
  content_id: string;
  topic: string;
  language: ContentLanguage;
  title: string;
  text: string;
  caption: string | null;
  alt_text: string | null;
  audio_transcript: string;
  image?: { url: string; alt_text: string } | null;
  audio_url?: string | null;
  audio_status?: 'ready' | 'generating' | 'failed' | 'missing';
  media_error?: string | null;
  safety_flags?: EducationSafetyFlag[];
  source_passages: PendingSourcePassage[];
  created_at: string;
}

/** N10 request */
export interface ListPendingRequest {
  language: ContentLanguage | null;
  limit: number | null;
}

/** N10 response */
export interface ListPendingResponse {
  items: PendingReviewItem[];
  total: number;
}

/** S4 approval request */
export interface ApprovalRequest {
  entity_type: 'education_content' | 'followup_summary';
  entity_id: string;
  decision: 'approve' | 'edit' | 'reject';
  reviewer_id: string;
  edited_fields: Record<string, string> | null;
  reason: string | null;
}

/** S4 approval response */
export interface ApprovalResponse {
  entity_type: string;
  entity_id: string;
  review_status: ReviewStatus;
  reviewed_by: string;
  reviewed_at: string;
}

