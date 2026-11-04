import type { ListContentRequest, ListPendingRequest } from '../models/education';

export const educationKeys = {
  all: ['education'] as const,
  lists: () => [...educationKeys.all, 'list'] as const,
  list: (req: ListContentRequest) => [...educationKeys.lists(), req] as const,
  details: () => [...educationKeys.all, 'detail'] as const,
  detail: (contentId: string, audience: string) =>
    [...educationKeys.details(), contentId, audience] as const,
  pending: () => [...educationKeys.all, 'pending'] as const,
  pendingList: (req: ListPendingRequest) => [...educationKeys.pending(), req] as const,
  approvals: () => [...educationKeys.all, 'approvals'] as const,
};

