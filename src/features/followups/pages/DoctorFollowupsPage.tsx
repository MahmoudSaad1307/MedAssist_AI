import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useDoctorFollowups, useApproveFollowup } from '../api/followups.queries';
import { QueryBoundary } from '@/shared/ui/QueryBoundary';
import { DoctorFollowupCard } from '../components/DoctorFollowupCard';
import { TrendBadge } from '../components/TrendBadge';
import { Button } from '@/shared/ui/Button';
import { Input } from '@/shared/ui/Input';
import { EmptyState } from '@/shared/ui/EmptyState';
import { Tabs, TabsList, TabsTrigger } from '@/shared/ui/Tabs';
import { useToast } from '@/shared/ui/use-toast';
import { getErrorMessage } from '@/core/api/error-messages';
import ScrollAnimation from '@/shared/ui/ScrollAnimation';
import {
  ClipboardList,
  AlertTriangle,
  LayoutGrid,
  Table as TableIcon,
  RefreshCw,
  Search,
  CheckCircle,
} from 'lucide-react';
import type { DoctorFollowupItem, FollowupStatus } from '../models/followup';
import {
  approvalStatusLabel,
  formatAnsweredAt,
  summaryPreparingText,
  unansweredLabel,
} from '../models/followup-labels';
import { useAuthStore } from '@/core/auth/auth.store';

/** The demo doctor, when the page is opened without a doctor logged in (the gateway stand-in used to fill it in). */
const DEMO_DOCTOR_ID = 'doc_003';

const DoctorFollowupsPage: React.FC = () => {
  const { t, i18n } = useTranslation('common');
  const isAr = i18n.language === 'ar';
  const { user } = useAuthStore();
  const doctorId = user?.doctor_id ?? DEMO_DOCTOR_ID;
  // Answered check-ins are the ones to review. M13 items carry no status, so each status is its own list.
  const [statusView, setStatusView] = useState<FollowupStatus>('answered');
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  // Only answered check-ins can have warning signs.
  const showFlaggedOnly = flaggedOnly && statusView === 'answered';
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [approvingId, setApprovingId] = useState<string | null>(null);

  const { toast } = useToast();
  // M13 lists one doctor's patients, so it needs the doctor's id (the contract requires it).
  const followupsQuery = useDoctorFollowups({
    doctor_id: doctorId,
    status: statusView,
    flagged_only: showFlaggedOnly,
    limit: 50,
  });

  const approveMutation = useApproveFollowup();

  const handleApprove = async (followupId: string) => {
    setApprovingId(followupId);
    try {
      await approveMutation.mutateAsync({
        entity_type: 'followup_summary',
        entity_id: followupId,
        decision: 'approve',
        reviewer_id: doctorId,
      });

      toast.success(
        isAr ? 'تم اعتماد الملخص' : 'AI Summary Approved',
        isAr ? 'تم اعتماد ملخص هذه المتابعة وحفظه.' : 'The summary of this check-in is approved and saved.'
      );
    } catch (err: unknown) {
      toast.error(isAr ? 'تعذر الاعتماد' : 'Approval Failed', getErrorMessage(err));
    } finally {
      setApprovingId(null);
    }
  };

  const filterItems = (items: DoctorFollowupItem[]) => {
    if (!searchQuery.trim()) return items;
    const q = searchQuery.toLowerCase();
    return items.filter(
      (item) =>
        item.patient_name.toLowerCase().includes(q) ||
        item.patient_id.toLowerCase().includes(q) ||
        (item.ai_summary ?? '').toLowerCase().includes(q)
    );
  };

  const emptyText = () => {
    if (searchQuery.trim()) return isAr ? 'لا توجد متابعات تطابق بحثك.' : 'No check-ins match your search.';
    if (statusView === 'pending')
      return isAr ? 'لا توجد استبيانات بانتظار إجابة المرضى.' : 'No check-in is waiting for a patient’s answer.';
    if (statusView === 'expired')
      return isAr ? 'لا توجد استبيانات انتهت مهلتها دون إجابة.' : 'No check-in has expired without an answer.';
    if (showFlaggedOnly)
      return isAr ? 'لا يوجد مرضى عليهم تنبيهات حاليًا.' : 'No patients currently have active triage flags.';
    return isAr ? 'لم يُجب أي مريض على استبيان متابعة بعد.' : 'No patient has answered a follow-up check-in yet.';
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Header */}
      <ScrollAnimation variant="fade-down" delay={0}>
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-[var(--border-default)] pb-4">
        <div>
          <h1 className="text-xl font-bold text-[var(--text-primary)]">
            {isAr ? 'فرز المتابعات' : 'Follow-up Triage'}
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            {isAr
              ? 'استبيانات المتابعة بعد زيارات مرضاك: من لديه علامات خطر أولًا، مع ملخص لإجاباته بالذكاء الاصطناعي تراجعه وتعتمده.'
              : 'Your patients’ check-ins after their visits: warning signs first, each with an AI summary of the answers for you to review.'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {/* View mode toggle */}
          <div className="flex rounded-lg border border-[var(--border-default)] p-0.5 bg-[var(--surface-subtle)]">
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              aria-pressed={viewMode === 'cards'}
              className={`rounded-md p-1.5 transition focus-ring ${
                viewMode === 'cards'
                  ? 'bg-[var(--surface-card)] text-teal-600 shadow-2xs font-semibold'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
              aria-label={isAr ? 'عرض البطاقات' : 'Cards View'}
            >
              <LayoutGrid className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              aria-pressed={viewMode === 'table'}
              className={`rounded-md p-1.5 transition focus-ring ${
                viewMode === 'table'
                  ? 'bg-[var(--surface-card)] text-teal-600 shadow-2xs font-semibold'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
              aria-label={isAr ? 'عرض الجدول' : 'Table View'}
            >
              <TableIcon className="h-4 w-4" />
            </button>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() => followupsQuery.refetch()}
            leftIcon={
              <RefreshCw
                className={`h-3.5 w-3.5 ${followupsQuery.isFetching ? 'animate-spin' : ''}`}
              />
            }
          >
            {t('actions.refresh')}
          </Button>
        </div>
      </div>
      </ScrollAnimation>

      {/* Filter and Search Bar */}
      <ScrollAnimation variant="fade-up" delay={100}>
      <div className="space-y-3 rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-4">
        <Tabs value={statusView} onValueChange={(value) => setStatusView(value as FollowupStatus)}>
          <TabsList className="grid w-full grid-cols-3 max-w-lg">
            <TabsTrigger value="answered">{isAr ? 'تمت الإجابة' : 'Answered'}</TabsTrigger>
            <TabsTrigger value="pending">{isAr ? 'بانتظار الإجابة' : 'Waiting for answer'}</TabsTrigger>
            <TabsTrigger value="expired">{isAr ? 'انتهت دون إجابة' : 'Expired'}</TabsTrigger>
          </TabsList>
        </Tabs>
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Input
            placeholder={isAr ? 'بحث باسم المريض، الرقم التعريفي، أو الأعراض...' : 'Search by patient name, ID, or symptoms...'}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            startIcon={<Search className="h-4 w-4" />}
          />
        </div>

        {/* Flagged Only Toggle */}
        {statusView === 'answered' && (
        <button
          type="button"
          onClick={() => setFlaggedOnly((prev) => !prev)}
          aria-pressed={flaggedOnly}
          className={`flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition focus-ring cursor-pointer ${
            flaggedOnly
              ? 'border-rose-500 bg-rose-500/10 text-rose-700 dark:text-rose-300'
              : 'border-[var(--border-default)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]'
          }`}
        >
          <AlertTriangle className="h-4 w-4 text-rose-500" />
          <span>{isAr ? `الحالات الحرجة فقط (${flaggedOnly ? 'مفعل' : 'معطل'})` : `Flagged Only (${flaggedOnly ? 'Active' : 'Off'})`}</span>
        </button>
        )}
      </div>
      </div>
      </ScrollAnimation>

      {/* No follow-ups: the message below, in the page's language (the boundary's own is English only).
          The list isn't wrapped in a fade-in: a list taller than ten screens would never appear (see each card's). */}
      <QueryBoundary
        query={followupsQuery}
        errorTitle={isAr ? 'تعذر تحميل المتابعات' : 'Failed to load follow-ups'}
        isEmpty={() => false}
      >
        {(data) => {
          const items = filterItems(data.items);

          if (items.length === 0) {
            return (
              <EmptyState
                icon={ClipboardList}
                title={isAr ? 'لا توجد متابعات' : 'No Follow-Up Records Found'}
                description={emptyText()}
              />
            );
          }

          if (viewMode === 'table') {
            return (
              <div className="overflow-x-auto rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] shadow-2xs">
                <table className="w-full text-start text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[var(--border-default)] bg-[var(--surface-subtle)] text-[var(--text-muted)] font-semibold uppercase tracking-wider text-[11px]">
                      <th className="py-3 px-4 text-start">{isAr ? 'المريض' : 'Patient'}</th>
                      <th className="py-3 px-4 text-start">{isAr ? 'وقت الإجابة' : 'Answered At'}</th>
                      <th className="py-3 px-4 text-start">{isAr ? 'الاتجاه' : 'Trend'}</th>
                      <th className="py-3 px-4 text-start min-w-[180px]">{isAr ? 'الحالة / التنبيه' : 'Status / Flag'}</th>
                      <th className="py-3 px-4 text-start min-w-[280px]">{isAr ? 'ملخص الإجابات (ذكاء اصطناعي)' : 'AI Summary'}</th>
                      <th className="py-3 px-4 text-end">{isAr ? 'الإجراء' : 'Action'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {items.map((item) => (
                      <tr
                        key={item.followup_id}
                        className={`hover:bg-[var(--surface-subtle)] transition ${
                          item.flagged ? 'bg-rose-500/[0.07]' : ''
                        }`}
                      >
                        <td className="py-3 px-4 font-bold text-[var(--text-primary)]">
                          <div className="whitespace-nowrap">{item.patient_name}</div>
                          <span className="font-mono text-[10px] text-[var(--text-muted)]">
                            {item.patient_id}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-[var(--text-secondary)] whitespace-nowrap">
                          {item.answered_at ? formatAnsweredAt(item.answered_at, isAr) : unansweredLabel(statusView, isAr)}
                        </td>
                        <td className="py-3 px-4">
                          <TrendBadge trend={item.trend} />
                        </td>
                        <td className="py-3 px-4">
                          {item.flagged ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/10 px-2 py-0.5 text-[11px] font-bold text-rose-700 dark:text-rose-300">
                              <AlertTriangle className="h-3 w-3" />
                              <span>{isAr ? 'تنبيه' : 'Flagged'}</span>
                            </span>
                          ) : item.answered_at ? (
                            <span className="text-[11px] text-[var(--text-muted)]">{isAr ? 'طبيعي' : 'Normal'}</span>
                          ) : (
                            <span className="text-[11px] text-[var(--text-muted)]">—</span>
                          )}
                          {item.flagged && item.flag_reason && (
                            <p dir="auto" className="mt-1 max-w-[220px] text-[11px] text-rose-700 dark:text-rose-300">
                              {item.flag_reason}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-4 text-[var(--text-secondary)]">
                          {item.ai_summary ? (
                            <>
                              <div className="text-[10px] font-semibold text-teal-700 dark:text-teal-400 mb-0.5">
                                {approvalStatusLabel(item.approval_status, isAr)}
                              </div>
                              <p dir="auto" className="line-clamp-2">{item.ai_summary}</p>
                            </>
                          ) : item.answered_at ? (
                            <p className="text-[11px] italic text-[var(--text-muted)]">{summaryPreparingText(isAr)}</p>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="py-3 px-4 text-end whitespace-nowrap">
                          {/* Only a summary can be approved: none before the patient answers and the AI summarises. */}
                          {item.ai_summary && item.approval_status === 'draft' ? (
                            <Button
                              variant="outline"
                              size="sm"
                              isLoading={approvingId === item.followup_id}
                              onClick={() => handleApprove(item.followup_id)}
                              leftIcon={<CheckCircle className="h-3.5 w-3.5 text-emerald-600" />}
                            >
                              {isAr ? 'اعتماد' : 'Approve'}
                            </Button>
                          ) : item.approval_status === 'approved' ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                              <CheckCircle className="h-3.5 w-3.5" />
                              <span>{isAr ? 'معتمد' : 'Approved'}</span>
                            </span>
                          ) : (
                            <span className="text-[11px] text-[var(--text-muted)]">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          }

          return (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {items.map((item, index) => (
                <ScrollAnimation key={item.followup_id} variant="fade-up" delay={index * 70}>
                  <DoctorFollowupCard
                    item={item}
                    listStatus={statusView}
                    onApprove={handleApprove}
                    isApproving={approvingId === item.followup_id}
                  />
                </ScrollAnimation>
              ))}
            </div>
          );
        }}
      </QueryBoundary>
    </div>
  );
};

export default DoctorFollowupsPage;
