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
} from '../models/education';
import { educationMockApi } from './education.mock';
import { educationHttpApi } from './education.http';
import { executeApiCall } from '@/core/api/mock-runner';

class EducationService implements EducationApi {
  async listContent(req: ListContentRequest): Promise<ListContentResponse> {
    return executeApiCall('N7', () => educationMockApi.listContent(req), () => educationHttpApi.listContent(req));
  }

  async getContent(req: GetContentRequest): Promise<EducationContent> {
    return executeApiCall('N8', () => educationMockApi.getContent(req), () => educationHttpApi.getContent(req));
  }

  async generateContent(req: GenerateContentRequest): Promise<GenerateContentResponse> {
    return executeApiCall('N9', () => educationMockApi.generateContent(req), () => educationHttpApi.generateContent(req));
  }

  async listPendingReview(req: ListPendingRequest): Promise<ListPendingResponse> {
    return executeApiCall('N10', () => educationMockApi.listPendingReview(req), () => educationHttpApi.listPendingReview(req));
  }

  async approveContent(req: ApprovalRequest): Promise<ApprovalResponse> {
    return executeApiCall('S4', () => educationMockApi.approveContent(req), () => educationHttpApi.approveContent(req));
  }
}

export const educationApi = new EducationService();

