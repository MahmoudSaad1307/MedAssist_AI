import React from 'react';
import type { ReminderItem } from '../models/reminder';
import { PhoneFrame } from '@/shared/ui/PhoneFrame';
import { Pill, Calendar, HeartPulse, ClipboardList, Smartphone } from 'lucide-react';

interface LockScreenSimulatorProps {
  reminder: ReminderItem;
}

export const LockScreenSimulator: React.FC<LockScreenSimulatorProps> = ({ reminder }) => {
  const getIcon = () => {
    switch (reminder.icon) {
      case 'pill':
        return <Pill className="h-5 w-5" />;
      case 'heart':
        return <HeartPulse className="h-5 w-5" />;
      case 'calendar':
        return <Calendar className="h-5 w-5" />;
      case 'clipboard':
        return <ClipboardList className="h-5 w-5" />;
      default:
        return <Pill className="h-5 w-5" />;
    }
  };

  return (
    <div className="space-y-4 text-start">
      <div className="space-y-0.5">
        <div className="flex items-center gap-2">
          <Smartphone className="h-4 w-4 text-teal-600 dark:text-teal-400" />
          <h3 className="text-sm font-bold text-[var(--text-primary)]">
            Privacy Simulator (Rule 2.7)
          </h3>
        </div>
        <p className="text-[11px] text-[var(--text-secondary)]">
          Demonstrates lock-screen privacy masking vs. authenticated in-app view
        </p>
      </div>

      <div className="flex justify-center">
        <PhoneFrame
          lockScreenText={reminder.lock_screen_text}
          unlockedTitle={reminder.title}
          unlockedBody={reminder.body_text}
          icon={getIcon()}
        />
      </div>

      <div className="rounded-xl bg-[var(--surface-subtle)] p-2.5 text-[10px] text-[var(--text-secondary)] border border-[var(--border-subtle)] text-center">
        <span className="font-bold text-[var(--text-primary)]">Rule 2.7 Privacy Rule: </span>
        Lock-screen notifications never reveal medications, diagnoses, or clinical results.
      </div>
    </div>
  );
};
