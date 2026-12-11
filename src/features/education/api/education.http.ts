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
  RegenerateMediaResponse,
} from '../models/education';
import { apiClient } from '@/core/api/api-client';

class EducationHttpApi implements EducationApi {
  async listContent(req: ListContentRequest): Promise<ListContentResponse> {
    const params = new URLSearchParams();
    params.set('audience', req.audience);
    if (req.topic) params.set('topic', req.topic);
    if (req.language) params.set('language', req.language);
    return apiClient.get<ListContentResponse>(`/api/education?${params.toString()}`);
  }

  async getContent(req: GetContentRequest): Promise<EducationContent> {
    return apiClient.get<EducationContent>(
      `/api/education/${encodeURIComponent(req.content_id)}`,
      { params: { audience: req.audience } }
    );
  }

  async generateContent(req: GenerateContentRequest): Promise<GenerateContentResponse> {
    return apiClient.post<GenerateContentResponse>('/api/education/generate', req, {
      timeoutMs: 90000,
    });
  }

  async listPendingReview(req: ListPendingRequest): Promise<ListPendingResponse> {
    const params = new URLSearchParams();
    if (req.language) params.set('language', req.language);
    if (req.limit) params.set('limit', String(req.limit));
    return apiClient.get<ListPendingResponse>(`/api/education/pending?${params.toString()}`);
  }

  async approveContent(req: ApprovalRequest): Promise<ApprovalResponse> {
    return apiClient.post<ApprovalResponse>('/api/approvals', req);
  }

  async regenerateMedia(contentId: string): Promise<RegenerateMediaResponse> {
    return apiClient.post<RegenerateMediaResponse>(
      `/api/education/${encodeURIComponent(contentId)}/media`,
      undefined,
      { timeoutMs: 90000 }
    );
  }
}

export const educationHttpApi = new EducationHttpApi();

