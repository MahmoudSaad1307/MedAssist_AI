import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Lock, Unlock, Wifi, Battery, Bell, ShieldCheck } from 'lucide-react';
import { cn } from '@/shared/utils/cn';

interface PhoneFrameProps {
  lockScreenText: string;
  unlockedTitle: string;
  unlockedBody: string;
  icon?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}

export const PhoneFrame: React.FC<PhoneFrameProps> = ({
  lockScreenText,
  unlockedTitle,
  unlockedBody,
  icon,
  actions,
  className,
}) => {
  const { i18n } = useTranslation('common');
  const isAr = i18n.language === 'ar';
  const [isUnlocked, setIsUnlocked] = useState(false);

  return (
    <div className={cn('flex flex-col items-center select-none', className)}>
      {/* Smartphone Outer Bezel */}
      <div className="relative w-[300px] sm:w-[320px] rounded-[42px] border-[10px] border-neutral-900 bg-black p-3 shadow-2xl ring-1 ring-neutral-800">
        {/* Top Camera & Speaker Notch */}
        <div className="absolute top-2 left-1/2 -translate-x-1/2 flex items-center justify-center gap-2 h-4 w-28 rounded-full bg-neutral-900 z-20">
          <div className="h-2 w-2 rounded-full bg-neutral-950" />
          <div className="h-1.5 w-10 rounded-full bg-neutral-800" />
        </div>

        {/* Screen Area */}
        <div className="relative flex flex-col justify-between h-[520px] rounded-[32px] overflow-hidden bg-gradient-to-b from-slate-900 via-neutral-900 to-slate-950 text-white p-5 pt-8">
          {/* Status bar */}
          <div className="flex items-center justify-between text-[11px] font-mono text-neutral-400">
            <span>20:00</span>
            <div className="flex items-center gap-1.5">
              <Wifi className="h-3 w-3" />
              <Battery className="h-3.5 w-3.5" />
            </div>
          </div>

          {/* Screen Content: Locked vs Unlocked */}
          {!isUnlocked ? (
            /* ── LOCKED SCREEN ── */
            <div className="my-auto space-y-6 text-center">
              <div className="space-y-1">
                <span className="text-4xl font-extrabold tracking-tight font-mono">20:00</span>
                <p className="text-xs text-neutral-400">{isAr ? 'الأربعاء، 4 نوفمبر' : 'Wednesday, 4 November'}</p>
              </div>

              {/* Generic Privacy Notification (NO DRUG / HEALTH INFO) */}
              <div className="rounded-2xl bg-white/10 p-4 text-start backdrop-blur-md border border-white/15 space-y-2 shadow-lg animate-in fade-in zoom-in-95">
                <div className="flex items-center justify-between text-xs font-semibold text-teal-300">
                  <div className="flex items-center gap-1.5">
                    <Bell className="h-3.5 w-3.5" />
                    <span>MedAssist AI</span>
                  </div>
                  <span className="text-[10px] text-neutral-400">{isAr ? 'الآن' : 'now'}</span>
                </div>
                <p dir="auto" className="text-xs font-medium text-white leading-snug">
                  {lockScreenText}
                </p>
                <div className={cn('flex items-center gap-1 text-[10px] text-teal-400', !isAr && 'font-mono')}>
                  <ShieldCheck className="h-3 w-3" />
                  <span>{isAr ? 'وضع الخصوصية: التفاصيل مخفية' : 'Privacy rule active: details hidden'}</span>
                </div>
              </div>

              {/* Unlock instruction */}
              <button
                type="button"
                onClick={() => setIsUnlocked(true)}
                className="inline-flex items-center gap-2 rounded-full bg-white/20 px-4 py-2 text-xs font-semibold text-white backdrop-blur-md hover:bg-white/30 focus-ring transition cursor-pointer"
              >
                <Lock className="h-3.5 w-3.5" />
                <span>{isAr ? 'اضغط لفتح الشاشة' : 'Tap to Unlock Screen'}</span>
              </button>
            </div>
          ) : (
            /* ── UNLOCKED SCREEN ── */
            <div className="my-auto space-y-4 animate-in fade-in slide-in-from-bottom-4">
              <div className="flex items-center justify-between border-b border-white/15 pb-2">
                <div className="flex items-center gap-1.5 text-xs text-teal-400 font-semibold">
                  <Unlock className="h-3.5 w-3.5" />
                  <span>{isAr ? 'تم فتح التطبيق' : 'App Unlocked'}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsUnlocked(false)}
                  className="text-[10px] text-neutral-400 hover:text-white underline cursor-pointer"
                >
                  {isAr ? 'اقفل الشاشة مجددًا' : 'Lock again'}
                </button>
              </div>

              {/* Full In-App Reminder Card with Clinical Details */}
              <div className="rounded-2xl bg-white/15 p-4 space-y-3 backdrop-blur-md border border-teal-500/30 text-start">
                <div className="flex items-center gap-3">
                  {icon && (
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-500/20 text-teal-300 shrink-0">
                      {icon}
                    </div>
                  )}
                  <div>
                    <h5 dir="auto" className="text-xs sm:text-sm font-bold text-white leading-tight">
                      {unlockedTitle}
                    </h5>
                    <p dir="auto" className="text-xs text-teal-200 mt-1 leading-snug">
                      {unlockedBody}
                    </p>
                  </div>
                </div>

                {actions && <div className="pt-2">{actions}</div>}
              </div>
            </div>
          )}

          {/* Bottom Home Indicator Bar */}
          <div className="mx-auto h-1 w-28 rounded-full bg-white/40" />
        </div>
      </div>
    </div>
  );
};

