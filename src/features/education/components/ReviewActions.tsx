import React, { useState } from 'react';
import { CheckCircle2, Pencil, XCircle, Loader2 } from 'lucide-react';
import { Button } from '@/shared/ui/Button';
import { useApproveContent } from '../api/education.queries';
import { getErrorMessage } from '@/core/api/error-messages';
import type { ApprovalRequest } from '../models/education';

interface ReviewActionsProps {
  contentId: string;
  reviewerId: string;
  /** Current edited field values — only sent when decision='edit' */
  editedFields: {
    text: string;
    caption: string;
    audio_transcript: string;
  };
  /** Whether the edit mode is active */
  isEditing: boolean;
  onToggleEdit: () => void;
  onApproved: () => void;
}

const ReviewActions: React.FC<ReviewActionsProps> = ({
  contentId,
  reviewerId,
  editedFields,
  isEditing,
  onToggleEdit,
  onApproved,
}) => {
  const [rejectReason, setRejectReason] = useState('');
  const [showRejectForm, setShowRejectForm] = useState(false);

  const approve = useApproveContent();

  const handleDecision = async (decision: 'approve' | 'edit' | 'reject') => {
    if (decision === 'reject' && !rejectReason.trim()) {
      setShowRejectForm(true);
      return;
    }

    const req: ApprovalRequest = {
      entity_type: 'education_content',
      entity_id: contentId,
      decision,
      reviewer_id: reviewerId,
      edited_fields:
        decision === 'edit'
          ? {
              text: editedFields.text,
              caption: editedFields.caption,
              audio_transcript: editedFields.audio_transcript,
            }
          : null,
      reason: decision === 'reject' ? rejectReason.trim() : null,
    };

    await approve.mutateAsync(req);
    onApproved();
  };

  const isPending = approve.isPending;

  return (
    <div className="space-y-3">
      {/* Error display */}
      {approve.isError && (
        <div
          className="rounded-lg border border-red-200 bg-red-50 p-3 dark:border-red-800/40 dark:bg-red-900/20"
          role="alert"
          aria-live="assertive"
        >
          <p className="text-xs text-red-700 dark:text-red-300">{getErrorMessage(approve.error)}</p>
        </div>
      )}

      {/* Reject reason textarea — shown when reject is tapped without a reason */}
      {showRejectForm && (
        <div className="space-y-2">
          <label
            htmlFor={`reject-reason-${contentId}`}
            className="block text-xs font-medium text-[var(--text-primary)]"
          >
            Rejection reason <span className="text-[var(--color-danger-500)]" aria-hidden="true">*</span>
          </label>
          <textarea
            id={`reject-reason-${contentId}`}
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            rows={3}
            placeholder="Explain why this content cannot be approved..."
            className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-3 py-2 text-sm text-[var(--text-primary)] focus-ring resize-none"
            aria-required="true"
          />
        </div>
      )}

      {/* Action buttons */}
      <div className="flex flex-wrap items-center gap-2">
        {/* Approve */}
        {!isEditing && !showRejectForm && (
          <Button
            type="button"
            variant="primary"
            className="bg-emerald-600 hover:bg-emerald-500 focus-visible:ring-emerald-500"
            onClick={() => handleDecision('approve')}
            disabled={isPending}
            aria-busy={isPending}
          >
            {isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            )}
            Approve
          </Button>
        )}

        {/* Edit toggle */}
        {!showRejectForm && (
          <>
            {isEditing ? (
              <Button
                type="button"
                variant="primary"
                onClick={() => handleDecision('edit')}
                disabled={isPending}
                aria-busy={isPending}
              >
                {isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                )}
                Save & Approve Edits
              </Button>
            ) : null}

            <Button
              type="button"
              variant="outline"
              onClick={onToggleEdit}
              disabled={isPending}
            >
              <Pencil className="h-4 w-4" aria-hidden="true" />
              {isEditing ? 'Cancel Edit' : 'Edit & Approve'}
            </Button>
          </>
        )}

        {/* Reject */}
        {showRejectForm ? (
          <>
            <Button
              type="button"
              variant="outline"
              className="border-red-300 text-red-600 hover:bg-red-50 dark:border-red-700 dark:text-red-400 dark:hover:bg-red-900/20"
              onClick={() => handleDecision('reject')}
              disabled={isPending || !rejectReason.trim()}
              aria-busy={isPending}
            >
              {isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <XCircle className="h-4 w-4" aria-hidden="true" />
              )}
              Confirm Rejection
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setShowRejectForm(false)}
              disabled={isPending}
            >
              Cancel
            </Button>
          </>
        ) : (
          !isEditing && (
            <Button
              type="button"
              variant="outline"
              className="border-red-300 text-red-600 hover:bg-red-50 dark:border-red-700 dark:text-red-400 dark:hover:bg-red-900/20"
              onClick={() => setShowRejectForm(true)}
              disabled={isPending}
            >
              <XCircle className="h-4 w-4" aria-hidden="true" />
              Reject
            </Button>
          )
        )}
      </div>
    </div>
  );
};

export default ReviewActions;

