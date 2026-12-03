import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useDoctorFollowups, useApproveFollowup } from '../api/followups.queries';
import { QueryBoundary } from '@/shared/ui/QueryBoundary';
import { DoctorFollowupCard } from '../components/DoctorFollowupCard';
import { TrendBadge } from '../components/TrendBadge';
import { Button } from '@/shared/ui/Button';
import { Input } from '@/shared/ui/Input';
import { EmptyState } from '@/shared/ui/EmptyState';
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
import type { DoctorFollowupItem } from '../models/followup';
import { useAuthStore } from '@/core/auth/auth.store';

/** The demo doctor, when the page is opened without a doctor logged in (the gateway stand-in used to fill it in). */
const DEMO_DOCTOR_ID = 'doc_003';

const DoctorFollowupsPage: React.FC = () => {
  const { t, i18n } = useTranslation('common');
  const isAr = i18n.language === 'ar';
  const { user } = useAuthStore();
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [approvingId, setApprovingId] = useState<string | null>(null);

  const { toast } = useToast();
  // M13 lists one doctor's patients, so it needs the doctor's id (the contract requires it).
  const followupsQuery = useDoctorFollowups({
    doctor_id: user?.doctor_id ?? DEMO_DOCTOR_ID,
    flagged_only: flaggedOnly,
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
        reviewer_id: 'doc_003',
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

  const formatTime = (isoStr: string) => {
    return new Intl.DateTimeFormat('en-GB', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Africa/Cairo',
    }).format(new Date(isoStr));
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Header */}
      <ScrollAnimation variant="fade-down" delay={0}>
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-[var(--border-default)] pb-4">
        <div>
          <h1 className="text-xl font-bold text-[var(--text-primary)]">
            {isAr ? 'لوحة متابعة استبيانات المرضى للأطباء' : 'Doctor Follow-Ups Dashboard'}
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            {isAr
              ? 'فرز المرضى بعد الزيارة، مراجعة مسودات الذكاء الاصطناعي، وتقييم مؤشرات المخاطر.'
              : 'Post-visit patient triage, AI drafts review, and risk escalation.'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {/* View mode toggle */}
          <div className="flex rounded-lg border border-[var(--border-default)] p-0.5 bg-[var(--surface-subtle)]">
            <button
              type="button"
              onClick={() => setViewMode('cards')}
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
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-4">
        <div className="relative flex-1 max-w-md">
          <Input
            placeholder={isAr ? 'بحث باسم المريض، الرقم التعريفي، أو الأعراض...' : 'Search by patient name, ID, or symptoms...'}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            startIcon={<Search className="h-4 w-4" />}
          />
        </div>

        {/* Flagged Only Toggle */}
        <button
          type="button"
          onClick={() => setFlaggedOnly((prev) => !prev)}
          className={`flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition focus-ring cursor-pointer ${
            flaggedOnly
              ? 'border-rose-500 bg-rose-500/10 text-rose-700 dark:text-rose-300'
              : 'border-[var(--border-default)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]'
          }`}
        >
          <AlertTriangle className="h-4 w-4 text-rose-500" />
          <span>{isAr ? `الحالات الحرجة فقط (${flaggedOnly ? 'مفعل' : 'معطل'})` : `Flagged Only (${flaggedOnly ? 'Active' : 'Off'})`}</span>
        </button>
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
                description={
                  flaggedOnly
                    ? isAr
                      ? 'لا يوجد مرضى عليهم تنبيهات حاليًا.'
                      : 'No patients currently have active triage flags.'
                    : searchQuery.trim()
                      ? isAr
                        ? 'لا توجد متابعات تطابق بحثك.'
                        : 'There are no answered follow-up check-ins matching your search.'
                      : isAr
                        ? 'لم يُجب أي مريض على استبيان متابعة بعد.'
                        : 'No patient has answered a follow-up check-in yet.'
                }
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
                      <th className="py-3 px-4 text-start">{isAr ? 'الحالة / التنبيه' : 'Status / Flag'}</th>
                      <th className="py-3 px-4 text-start min-w-[280px]">{isAr ? 'مسودة ملخص الذكاء الاصطناعي' : 'AI Draft Summary'}</th>
                      <th className="py-3 px-4 text-end">{isAr ? 'الإجراء' : 'Action'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {items.map((item) => (
                      <tr
                        key={item.followup_id}
                        className={`hover:bg-[var(--surface-subtle)] transition ${
                          item.flagged ? 'bg-rose-500/[0.02]' : ''
                        }`}
                      >
                        <td className="py-3 px-4 font-bold text-[var(--text-primary)]">
                          <div>{item.patient_name}</div>
                          <span className="font-mono text-[10px] text-[var(--text-muted)]">
                            {item.patient_id}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-[var(--text-secondary)] whitespace-nowrap">
                          {item.answered_at ? formatTime(item.answered_at) : isAr ? 'لم يُجب بعد' : 'Not answered yet'}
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
                          ) : (
                            <span className="text-[11px] text-[var(--text-muted)]">{isAr ? 'طبيعي' : 'Normal'}</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-[var(--text-secondary)]">
                          <div className="flex items-center gap-1 text-[10px] font-semibold text-teal-700 dark:text-teal-400 mb-0.5">
                            <span>{isAr ? 'مسودة' : 'AI draft'}</span>
                            <span>•</span>
                            <span className="uppercase">{item.approval_status}</span>
                          </div>
                          <p className="line-clamp-2">{item.ai_summary ?? '—'}</p>
                        </td>
                        <td className="py-3 px-4 text-end whitespace-nowrap">
                          {item.approval_status === 'draft' ? (
                            <Button
                              variant="outline"
                              size="sm"
                              isLoading={approvingId === item.followup_id}
                              onClick={() => handleApprove(item.followup_id)}
                              leftIcon={<CheckCircle className="h-3.5 w-3.5 text-emerald-600" />}
                            >
                              {isAr ? 'اعتماد' : 'Approve'}
                            </Button>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                              <CheckCircle className="h-3.5 w-3.5" />
                              <span>{isAr ? 'معتمد' : 'Approved'}</span>
                            </span>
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
