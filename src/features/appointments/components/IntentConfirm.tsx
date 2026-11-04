import React, { useState } from 'react';
import type { ParsedIntent, ParseIntentResponse, TimeOfDay } from '../models/appointment';
import { MOCK_DOCTORS } from '../mocks/appointments.data';
import { Button } from '@/shared/ui/Button';
import { Input } from '@/shared/ui/Input';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/shared/ui/Select';
import { RadioGroup, RadioGroupItem } from '@/shared/ui/RadioGroup';
import { Bot, ArrowRight, ArrowLeft } from 'lucide-react';

interface IntentConfirmProps {
  parsedData: ParseIntentResponse;
  rawText: string;
  onConfirm: (confirmedIntent: ParsedIntent) => void;
  onBack: () => void;
}

export const IntentConfirm: React.FC<IntentConfirmProps> = ({
  parsedData,
  rawText,
  onConfirm,
  onBack,
}) => {
  const [intent, setIntent] = useState<ParsedIntent>({ ...parsedData.intent });

  const confidencePercent = Math.round(parsedData.confidence * 100);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onConfirm(intent);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6 text-start max-w-xl mx-auto">
      <div className="space-y-1">
        <h2 className="text-lg font-bold text-[var(--text-primary)]">
          Step 2: Confirm What We Understood
        </h2>
        <p className="text-xs text-[var(--text-secondary)]">
          The AI never books an appointment by itself. Review the dates and doctor below, and make changes if needed.
        </p>
      </div>

      {/* AI Understanding Summary Card */}
      <div className="rounded-2xl border border-teal-500/30 bg-teal-500/10 p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-bold text-teal-800 dark:text-teal-300">
            <Bot className="h-4 w-4" />
            <span>AI Intent Interpretation</span>
          </div>
          <span className="rounded-full bg-teal-500/20 px-2.5 py-0.5 text-[11px] font-mono font-bold text-teal-900 dark:text-teal-200">
            {confidencePercent}% confidence
          </span>
        </div>

        <p className="text-sm font-bold text-[var(--text-primary)]">
          &ldquo;{parsedData.summary_text}&rdquo;
        </p>

        <p className="text-[11px] text-[var(--text-secondary)] italic">
          Extracted from your request: &ldquo;{rawText}&rdquo;
        </p>
      </div>

      {/* Manual Corrections Grid */}
      <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 space-y-4">
        <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
          Adjust Booking Parameters
        </h3>

        {/* Date Range inputs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            label="Search From"
            type="date"
            value={intent.date_from}
            onChange={(e) => setIntent({ ...intent, date_from: e.target.value })}
            required
          />
          <Input
            label="Search To (max 14 days)"
            type="date"
            value={intent.date_to}
            onChange={(e) => setIntent({ ...intent, date_to: e.target.value })}
            required
          />
        </div>

        {/* Time of day radio group */}
        <div className="space-y-1.5">
          <span className="block text-xs font-semibold text-[var(--text-primary)]">
            Preferred Time of Day
          </span>
          <RadioGroup
            value={intent.time_of_day}
            onValueChange={(val) => setIntent({ ...intent, time_of_day: val as TimeOfDay })}
            className="grid grid-cols-4 gap-2"
          >
            {[
              { id: 'intent-any', value: 'any', label: 'Any' },
              { id: 'intent-morning', value: 'morning', label: 'Morning' },
              { id: 'intent-afternoon', value: 'afternoon', label: 'Afternoon' },
              { id: 'intent-evening', value: 'evening', label: 'Evening' },
            ].map((t) => (
              <label
                key={t.value}
                htmlFor={t.id}
                className={`flex items-center justify-center rounded-lg border p-2 text-xs font-medium cursor-pointer transition focus-ring ${
                  intent.time_of_day === t.value
                    ? 'border-teal-600 bg-teal-500/10 text-teal-700 dark:text-teal-300 shadow-xs font-bold'
                    : 'border-[var(--border-default)] hover:bg-[var(--surface-subtle)]'
                }`}
              >
                <RadioGroupItem value={t.value} id={t.id} className="sr-only" />
                <span>{t.label}</span>
              </label>
            ))}
          </RadioGroup>
        </div>

        {/* Doctor selection */}
        <div className="space-y-1.5">
          <label htmlFor="intent-doc-select" className="block text-xs font-semibold text-[var(--text-primary)]">
            Doctor / Specialist
          </label>
          <Select
            value={intent.doctor_id || 'all'}
            onValueChange={(val) => setIntent({ ...intent, doctor_id: val === 'all' ? null : val })}
          >
            <SelectTrigger id="intent-doc-select">
              <SelectValue placeholder="Any Available Doctor" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Any Available Doctor</SelectItem>
              {MOCK_DOCTORS.map((doc) => (
                <SelectItem key={doc.id} value={doc.id}>
                  {doc.name} ({doc.specialty})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="flex items-center justify-between pt-2">
        <Button
          type="button"
          variant="outline"
          onClick={onBack}
          leftIcon={<ArrowLeft className="h-4 w-4 rtl:rotate-180" />}
        >
          Change Request
        </Button>
        <Button
          type="submit"
          variant="primary"
          rightIcon={<ArrowRight className="h-4 w-4 rtl:rotate-180" />}
        >
          View Matching Slots
        </Button>
      </div>
    </form>
  );
};
