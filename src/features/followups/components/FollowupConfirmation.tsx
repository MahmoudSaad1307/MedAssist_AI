import React from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2, ShieldCheck, Home, Calendar } from 'lucide-react';
import { Button } from '@/shared/ui/Button';
import { Link } from 'react-router-dom';

interface FollowupConfirmationProps {
  /** The calm message from M12, already in the patient's language. */
  message: string;
  receivedAt: string;
}

export const FollowupConfirmation: React.FC<FollowupConfirmationProps> = ({ message, receivedAt }) => {
  const { i18n } = useTranslation('common');
  const isAr = i18n.language === 'ar';
  const formattedTime = new Intl.DateTimeFormat(isAr ? 'ar-EG-u-nu-latn' : 'en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Africa/Cairo',
  }).format(new Date(receivedAt));

  return (
    <div className="space-y-6 text-start max-w-xl mx-auto">
      {/* Calm Confirmation Card */}
      <div className="rounded-3xl border border-emerald-500/30 bg-emerald-500/10 p-8 text-center space-y-4">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/20 text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="h-8 w-8" />
        </div>

        <div className="space-y-1.5">
          <h2 className="text-xl font-bold text-[var(--text-primary)]">{message}</h2>
          <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
            {isAr
              ? `تم تسجيل إجاباتك بأمان يوم ${formattedTime}، ووصلت إلى فريق الرعاية.`
              : `Your clinical follow-up check-in was safely recorded on ${formattedTime}. Your care team has received your answers.`}
          </p>
        </div>

        <div className="inline-flex items-center gap-2 rounded-full bg-[var(--surface-card)] px-3.5 py-1.5 text-xs text-emerald-700 dark:text-emerald-300 border border-emerald-500/20 font-semibold shadow-2xs">
          <ShieldCheck className="h-4 w-4" />
          <span>{isAr ? 'الحالة: تم الإرسال' : 'Status: Verified & Submitted'}</span>
        </div>
      </div>

      {/* Reassurance Notice (No clinical flags shown to patient!) */}
      <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 text-xs text-[var(--text-secondary)] space-y-2">
        <h3 className="font-bold text-[var(--text-primary)]">{isAr ? 'ملاحظة مهمة' : 'Important Patient Note'}</h3>
        <p>
          {isAr
            ? 'يراجع الفريق الطبي إجابات المتابعة خلال ساعات عمل العيادة. إذا رأى طبيبك أنك تحتاج إلى زيارة أخرى أو تعديل في العلاج، فسيتواصل معك فريق العيادة مباشرة.'
            : 'Our medical staff monitors all check-in responses during regular clinic hours. If your doctor feels an additional visit or adjustment is needed, clinic staff will contact you directly.'}
        </p>
        <p className="text-[11px] text-[var(--text-muted)] italic">
          {isAr
            ? 'إذا شعرت بألم شديد مفاجئ أو ضيق في الصدر أو صعوبة في التنفس، فاطلب الرعاية الطارئة فورًا.'
            : 'If you experience sudden severe pain, chest discomfort, or difficulty breathing, please seek immediate emergency care.'}
        </p>
      </div>

      {/* Navigation */}
      <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-4">
        <Link to="/" className="w-full sm:w-auto">
          <Button variant="outline" leftIcon={<Home className="h-4 w-4" />} className="w-full">
            {isAr ? 'العودة إلى الرئيسية' : 'Return to Hub'}
          </Button>
        </Link>
        <Link to="/appointments" className="w-full sm:w-auto">
          <Button variant="primary" leftIcon={<Calendar className="h-4 w-4" />} className="w-full">
            {isAr ? 'عرض مواعيدي' : 'View My Appointments'}
          </Button>
        </Link>
      </div>
    </div>
  );
};

