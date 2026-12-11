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
import { educationHttpApi } from './education.http';
import { executeApiCall } from '@/core/api/mock-runner';

class EducationService implements EducationApi {
  private run<T>(endpointId: string, mock: (api: EducationApi) => Promise<T>, http: () => Promise<T>): Promise<T> {
    if (!__MOCKS_ENABLED__) {
      return http();
    }
    return executeApiCall(endpointId, async () => {
      const { educationMockApi } = await import('./education.mock');
      return mock(educationMockApi);
    }, http);
  }

  async listContent(req: ListContentRequest): Promise<ListContentResponse> {
    return this.run('N7', (api) => api.listContent(req), () => educationHttpApi.listContent(req));
  }

  async getContent(req: GetContentRequest): Promise<EducationContent> {
    return this.run('N8', (api) => api.getContent(req), () => educationHttpApi.getContent(req));
  }

  async generateContent(req: GenerateContentRequest): Promise<GenerateContentResponse> {
    return this.run('N9', (api) => api.generateContent(req), () => educationHttpApi.generateContent(req));
  }

  async listPendingReview(req: ListPendingRequest): Promise<ListPendingResponse> {
    return this.run('N10', (api) => api.listPendingReview(req), () => educationHttpApi.listPendingReview(req));
  }

  async approveContent(req: ApprovalRequest): Promise<ApprovalResponse> {
    return this.run('S4', (api) => api.approveContent(req), () => educationHttpApi.approveContent(req));
  }

  async regenerateMedia(contentId: string): Promise<RegenerateMediaResponse> {
    return this.run('N8', (api) => api.regenerateMedia(contentId), () => educationHttpApi.regenerateMedia(contentId));
  }
}

export const educationApi = new EducationService();
