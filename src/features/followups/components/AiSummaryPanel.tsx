import React from 'react';
import { useTranslation } from 'react-i18next';
import type { ApprovalStatus } from '../models/followup';
import { approvalStatusLabel } from '../models/followup-labels';
import { Bot, CheckCircle, XCircle, AlertCircle } from 'lucide-react';
import { Button } from '@/shared/ui/Button';

interface AiSummaryPanelProps {
  summary: string;
  approvalStatus: ApprovalStatus;
  onApprove: () => void;
  isApproving?: boolean;
}

export const AiSummaryPanel: React.FC<AiSummaryPanelProps> = ({
  summary,
  approvalStatus,
  onApprove,
  isApproving = false,
}) => {
  const { i18n } = useTranslation('common');
  const isAr = i18n.language === 'ar';
  return (
    <div className="rounded-2xl border border-teal-500/30 bg-teal-500/5 p-4 space-y-3 text-start">
      {/* Header with AI draft warning badge */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-bold text-teal-800 dark:text-teal-300">
          <Bot className="h-4 w-4" />
          <span>{isAr ? 'ملخص إجابات المريض بالذكاء الاصطناعي' : 'AI summary of the patient’s answers'}</span>
        </div>

        {approvalStatus === 'draft' ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-bold text-amber-800 dark:text-amber-300 border border-amber-500/20">
            <AlertCircle className="h-3 w-3" />
            <span>{approvalStatusLabel(approvalStatus, isAr)}</span>
          </span>
        ) : approvalStatus === 'approved' ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800 dark:text-emerald-300 border border-emerald-500/20">
            <CheckCircle className="h-3 w-3" />
            <span>{approvalStatusLabel(approvalStatus, isAr)}</span>
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/10 px-2.5 py-0.5 text-[11px] font-bold text-rose-800 dark:text-rose-300 border border-rose-500/20">
            <XCircle className="h-3 w-3" />
            <span>{approvalStatusLabel(approvalStatus, isAr)}</span>
          </span>
        )}
      </div>

      <p dir="auto" className="text-xs text-[var(--text-primary)] leading-relaxed bg-[var(--surface-card)] p-3 rounded-xl border border-[var(--border-subtle)]">
        &ldquo;{summary}&rdquo;
      </p>

      {/* S4 Approval Action */}
      {approvalStatus === 'draft' && (
        <div className="flex justify-end pt-1">
          <Button
            type="button"
            variant="outline"
            size="sm"
            isLoading={isApproving}
            onClick={onApprove}
            leftIcon={<CheckCircle className="h-3.5 w-3.5 text-emerald-600" />}
          >
            {isAr ? 'اعتماد الملخص' : 'Approve AI Summary'}
          </Button>
        </div>
      )}
    </div>
  );
};

