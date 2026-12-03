import React from 'react';
import { useTranslation } from 'react-i18next';
import type { DoctorFollowupItem } from '../models/followup';
import { TrendBadge } from './TrendBadge';
import { AiSummaryPanel } from './AiSummaryPanel';
import { User, Clock, AlertTriangle } from 'lucide-react';

interface DoctorFollowupCardProps {
  item: DoctorFollowupItem;
  onApprove: (followupId: string) => void;
  isApproving?: boolean;
}

export const DoctorFollowupCard: React.FC<DoctorFollowupCardProps> = ({
  item,
  onApprove,
  isApproving = false,
}) => {
  const { i18n } = useTranslation('common');
  const isAr = i18n.language === 'ar';
  const formatTime = (isoStr: string) => {
    return new Intl.DateTimeFormat(isAr ? 'ar-EG-u-nu-latn' : 'en-GB', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Africa/Cairo',
    }).format(new Date(isoStr));
  };

  return (
    <div
      className={`rounded-2xl border p-5 transition space-y-4 text-start ${
        item.flagged
          ? 'border-rose-500/40 bg-rose-500/[0.02] shadow-xs'
          : 'border-[var(--border-default)] bg-[var(--surface-card)]'
      }`}
    >
      {/* Top row: Patient info & Trend */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-500/10 text-teal-700 dark:text-teal-300 font-bold shrink-0">
            <User className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                {item.patient_name}
              </h3>
              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                ({item.patient_id})
              </span>
            </div>
            <div className="flex items-center gap-1 text-[11px] text-[var(--text-secondary)]">
              <Clock className="h-3 w-3" />
              <span>
                {item.answered_at
                  ? isAr
                    ? `أجاب: ${formatTime(item.answered_at)} (بتوقيت القاهرة)`
                    : `Answered: ${formatTime(item.answered_at)} (Cairo)`
                  : isAr
                    ? 'لم يُجب بعد'
                    : 'Not answered yet'}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <TrendBadge trend={item.trend} />
          {item.flagged && (
            <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2.5 py-0.5 text-xs font-bold text-rose-800 dark:text-rose-300 border border-rose-500/30">
              <AlertTriangle className="h-3.5 w-3.5" />
              <span>{isAr ? 'يحتاج مراجعة' : 'Flagged for Review'}</span>
            </span>
          )}
        </div>
      </div>

      {/* Flag Reason Banner if flagged */}
      {item.flagged && item.flag_reason && (
        <div className="flex items-start gap-2 rounded-xl bg-rose-500/10 p-3 text-xs text-rose-800 dark:text-rose-300 border border-rose-500/20">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold">{isAr ? 'سبب التنبيه: ' : 'Clinical Flag Reason: '}</span>
            <span>{item.flag_reason}</span>
          </div>
        </div>
      )}

      {/* AI Summary and Doctor Approval Gate (only once there is a summary to approve) */}
      {item.ai_summary && (
        <AiSummaryPanel
          summary={item.ai_summary}
          approvalStatus={item.approval_status}
          onApprove={() => onApprove(item.followup_id)}
          isApproving={isApproving}
        />
      )}
    </div>
  );
};

