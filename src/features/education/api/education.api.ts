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

export interface EducationApi {
  listContent(req: ListContentRequest): Promise<ListContentResponse>;
  getContent(req: GetContentRequest): Promise<EducationContent>;
  generateContent(req: GenerateContentRequest): Promise<GenerateContentResponse>;
  listPendingReview(req: ListPendingRequest): Promise<ListPendingResponse>;
  approveContent(req: ApprovalRequest): Promise<ApprovalResponse>;
  regenerateMedia(contentId: string): Promise<RegenerateMediaResponse>;
}

