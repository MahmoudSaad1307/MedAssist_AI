import type { EducationApi } from './education.api';
import type {
  ListContentRequest,
  ListContentResponse,
  GetContentRequest,
  EducationContent,
  GenerateContentRequest,
  GenerateContentResponse,
  ListPendingRequest,
  ListPendingResponse,
  ApprovalRequest,
  ApprovalResponse,
  EducationContentSummary,
  PendingReviewItem,
  GeneratedContentItem,
  RegenerateMediaResponse,
} from '../models/education';
import {
  MOCK_EDUCATION_CONTENT,
  MOCK_PENDING_REVIEW,
} from '../mocks/education.data';
import { ApiError } from '@/core/api/api-error';

function delay(ms = 500): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randomDelay(): Promise<void> {
  return delay(300 + Math.random() * 600);
}

class EducationMockApi implements EducationApi {
  private items: EducationContent[] = [...MOCK_EDUCATION_CONTENT];
  private pendingItems: PendingReviewItem[] = [...MOCK_PENDING_REVIEW];

  private summaries(): EducationContentSummary[] {
    return this.items.map((c) => ({
      content_id: c.content_id,
      topic: c.topic,
      language: c.language,
      title: c.title,
      review_status: c.review_status,
      updated_at: c.updated_at,
    }));
  }

  async listContent(req: ListContentRequest): Promise<ListContentResponse> {
    await randomDelay();

    if (req.language && req.language !== 'ar' && req.language !== 'en') {
      throw new ApiError(400, 'UNSUPPORTED_LANGUAGE', 'Language must be "ar" or "en".');
    }

    let items = [...this.summaries()];

    // Patient: only approved
    if (req.audience === 'patient') {
      items = items.filter((c) => c.review_status === 'approved');
    }

    if (req.topic) {
      items = items.filter((c) => c.topic.toLowerCase() === req.topic!.toLowerCase());
    }

    if (req.language) {
      items = items.filter((c) => c.language === req.language);
    }

    return { items, total: items.length };
  }

  async getContent(req: GetContentRequest): Promise<EducationContent> {
    await randomDelay();

    const content = this.items.find((c) => c.content_id === req.content_id);

    if (!content) {
      throw new ApiError(404, 'CONTENT_NOT_FOUND', `Content ${req.content_id} not found.`);
    }

    if (req.audience === 'patient' && content.review_status !== 'approved') {
      throw new ApiError(403, 'CONTENT_NOT_APPROVED', 'This content is not yet approved for patients.');
    }

    return { ...content };
  }

  async generateContent(req: GenerateContentRequest): Promise<GenerateContentResponse> {
    await delay(1200); // simulate longer generation

    if (!req.topic || req.topic.trim().length === 0) {
      throw new ApiError(400, 'INVALID_INPUT', 'Topic is required.');
    }

    if (req.languages.length === 0) {
      throw new ApiError(400, 'INVALID_INPUT', 'At least one language is required.');
    }

    // Simulate NO_SOURCES_FOUND for unknown topics
    const knownTopics = ['hba1c', 'diabetes', 'hypertension', 'blood pressure', 'glucose'];
    const topicLower = req.topic.toLowerCase();
    const hasSource = knownTopics.some((t) => topicLower.includes(t));

    if (!hasSource) {
      throw new ApiError(422, 'NO_SOURCES_FOUND', `No reliable sources found in the knowledge base for topic "${req.topic}". Please upload relevant documents first.`);
    }

    const items: GeneratedContentItem[] = req.languages.map((lang, idx) => ({
      content_id: `edu_${Date.now()}_${idx}`,
      language: lang,
      review_status: 'pending' as const,
    }));

    // Add mock items to pending queue
    for (const item of items) {
      const existing = this.items.find((c) => c.topic === topicLower && c.language === item.language);
      if (!existing) {
        this.pendingItems.push({
          content_id: item.content_id,
          topic: req.topic,
          language: item.language,
          title: item.language === 'ar' ? `محتوى جديد: ${req.topic}` : `New content: ${req.topic}`,
          text: `[AI Draft] Plain-language explanation of "${req.topic}" written from retrieved knowledge base passages. This content requires doctor review before publication.`,
          caption: null,
          alt_text: null,
          audio_transcript: `[AI Draft] Audio transcript for "${req.topic}" content in ${item.language}.`,
          source_passages: [],
          created_at: new Date().toISOString(),
        });
      }
    }

    return { items };
  }

  async listPendingReview(req: ListPendingRequest): Promise<ListPendingResponse> {
    await randomDelay();

    let items = [...this.pendingItems];

    if (req.language) {
      items = items.filter((p) => p.language === req.language);
    }

    if (req.limit && req.limit > 0) {
      items = items.slice(0, req.limit);
    }

    // Oldest first
    items.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());

    return { items, total: items.length };
  }

  async approveContent(req: ApprovalRequest): Promise<ApprovalResponse> {
    await delay(400);

    const contentItem = this.items.find((c) => c.content_id === req.entity_id);
    const pendingItem = this.pendingItems.find((p) => p.content_id === req.entity_id);

    if (!contentItem && !pendingItem) {
      throw new ApiError(404, 'ENTITY_NOT_FOUND', `Content ${req.entity_id} not found.`);
    }

    if (contentItem && contentItem.review_status !== 'pending') {
      throw new ApiError(409, 'ALREADY_REVIEWED', 'This content has already been reviewed.');
    }

    const reviewedAt = new Date().toISOString();

    if (contentItem) {
      if (req.decision === 'approve') {
        contentItem.review_status = 'approved';
      } else if (req.decision === 'edit') {
        contentItem.review_status = 'approved';
        if (req.edited_fields) {
          if (req.edited_fields.text) contentItem.text = req.edited_fields.text;
          if (req.edited_fields.caption) contentItem.caption = req.edited_fields.caption;
          if (req.edited_fields.audio_transcript) {
            contentItem.audio = { ...contentItem.audio, transcript: req.edited_fields.audio_transcript };
          }
        }
      } else {
        contentItem.review_status = 'rejected';
      }
      contentItem.reviewed_by = req.reviewer_id;
      contentItem.reviewed_at = reviewedAt;
      contentItem.updated_at = reviewedAt;
    }

    // Remove from pending queue
    const pendingIdx = this.pendingItems.findIndex((p) => p.content_id === req.entity_id);
    if (pendingIdx !== -1) {
      this.pendingItems.splice(pendingIdx, 1);
    }

    const finalStatus = req.decision === 'reject' ? 'rejected' : 'approved';

    return {
      entity_type: req.entity_type,
      entity_id: req.entity_id,
      review_status: finalStatus,
      reviewed_by: req.reviewer_id,
      reviewed_at: reviewedAt,
    };
  }

  async regenerateMedia(contentId: string): Promise<RegenerateMediaResponse> {
    await delay(300);
    const pending = this.pendingItems.find((p) => p.content_id === contentId);
    const existing = this.items.find((c) => c.content_id === contentId);
    if (!pending && !existing) {
      throw new ApiError(404, 'CONTENT_NOT_FOUND', `Content ${contentId} not found.`);
    }
    return {
      content_id: contentId,
      image_url: pending?.image?.url ?? existing?.image?.url ?? null,
      audio_url: pending?.audio_url ?? existing?.audio?.url ?? null,
      warnings: [],
    };
  }
}

export const educationMockApi = new EducationMockApi();

