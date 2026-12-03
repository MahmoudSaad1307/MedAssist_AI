import type { ApprovalStatus, FollowupStatus } from './followup';

/** When a check-in was answered: Cairo time, in the page's language, with Western digits like the rest of the site. */
export function formatAnsweredAt(iso: string, isAr: boolean): string {
  return new Intl.DateTimeFormat(isAr ? 'ar-EG-u-nu-latn' : 'en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Africa/Cairo',
  }).format(new Date(iso));
}

/**
 * A check-in without an answer. M13 items carry no status, so the page passes the one it asked for: a list of expired
 * check-ins says so, any other says the patient hasn't answered yet.
 */
export function unansweredLabel(listStatus: FollowupStatus, isAr: boolean): string {
  if (listStatus === 'expired') return isAr ? 'انتهت المهلة دون إجابة' : 'Expired without an answer';
  return isAr ? 'لم يُجب بعد' : 'Not answered yet';
}

/** Where the doctor's review of the AI summary stands (M13 approval_status), in the page's language. */
export function approvalStatusLabel(status: ApprovalStatus, isAr: boolean): string {
  switch (status) {
    case 'approved':
      return isAr ? 'اعتمدها الطبيب' : 'Doctor approved';
    case 'rejected':
      return isAr ? 'مرفوضة' : 'Rejected';
    case 'draft':
    default:
      return isAr ? 'مسودة، تحتاج مراجعتك' : 'AI draft, needs your review';
  }
}

/** An answered check-in whose AI summary isn't there yet: the service retries every 5 minutes while the AI is down. */
export function summaryPreparingText(isAr: boolean): string {
  return isAr
    ? 'يجري إعداد ملخص الإجابات، وسيظهر هنا عند اكتماله.'
    : 'The summary of the answers is being prepared and will show here when it is ready.';
}
