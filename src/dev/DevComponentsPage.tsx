import React, { useState } from 'react';
import {
  Button,
  Input,
  Textarea,
  StatusBadge,
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
  SelectGroup,
  SelectLabel,
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
  DialogClose,
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
  Tooltip,
  TooltipTrigger,
  TooltipContent,
  RadioGroup,
  RadioGroupItem,
  Stepper,
  DateRangePicker,
  Pagination,
  AudioPlayer,
  TranscriptView,
  Dropzone,
  PhoneFrame,
  useToast,
  type HealthcareStatus,
  type DateRangeValue,
  ScrollAnimation,
} from '@/shared/ui';
import {
  Calendar,
  Search,
  Mail,
  Send,
  Pill,
  Sparkles,
  Trash2,
  HelpCircle,
} from 'lucide-react';

const DevComponentsPage: React.FC = () => {
  const { toast } = useToast();

  // Component local states for live demos
  const [btnLoading, setBtnLoading] = useState(false);
  const [selectVal, setSelectVal] = useState('doc_003');
  const [radioVal, setRadioVal] = useState('better');
  const [stepperStep, setStepperStep] = useState(1);
  const [dateRange, setDateRange] = useState<DateRangeValue>({
    date_from: '2026-11-09',
    date_to: '2026-11-15',
    time_of_day: 'morning',
  });
  const [page, setPage] = useState(1);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [sampleText, setSampleText] = useState('Need appointment next week in the morning');

  const demoSteps = [
    { id: 1, title: 'Tell us when', description: 'Intent parsing' },
    { id: 2, title: 'Confirm details', description: 'Review AI parse' },
    { id: 3, title: 'Pick slot', description: 'Doctor slot grid' },
    { id: 4, title: 'Confirmation', description: 'Booking created' },
  ];

  const healthcareStatuses: HealthcareStatus[] = [
    'booked',
    'completed',
    'cancelled',
    'missed',
    'pending',
    'snoozed',
    'sent',
    'answered',
    'expired',
    'improving',
    'same',
    'worsening',
    'uploaded',
    'extracting',
    'chunking',
    'embedding',
    'stored',
    'failed',
    'approved',
    'rejected',
    'draft',
    'mock',
    'live',
  ];

  return (
    <div className="space-y-10 pb-16 text-start">
      {/* Header */}
      <ScrollAnimation variant="fade-down" delay={0}>
        <div className="border-b border-[var(--border-default)] pb-4 space-y-1">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-teal-500/10 px-3 py-1 text-xs font-semibold text-teal-700 dark:text-teal-300">
            <Sparkles className="h-3.5 w-3.5" />
            <span>Interactive UI Component Lab</span>
          </div>
          <h1 className="text-2xl font-bold text-[var(--text-primary)]">
            Shared Design System Catalog
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            WCAG 2.2 AA compliant, 44px min touch targets, keyboard accessible, RTL ready, styled with OKLCH tokens.
          </p>
        </div>
      </ScrollAnimation>

      {/* 0. ScrollAnimation Showcase */}
      <section className="space-y-4">
        <h2 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
          <span>0. Scroll Animation Variants</span>
          <span className="text-xs font-normal text-[var(--text-muted)]">
            (fade-up, fade-down, fade-left, fade-right, zoom-in)
          </span>
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <ScrollAnimation variant="fade-up" delay={0}>
            <div className="rounded-xl border border-teal-500/30 bg-teal-500/5 p-4 text-center">
              <span className="text-xs font-bold text-teal-700 dark:text-teal-300">fade-up</span>
            </div>
          </ScrollAnimation>
          <ScrollAnimation variant="fade-down" delay={100}>
            <div className="rounded-xl border border-teal-500/30 bg-teal-500/5 p-4 text-center">
              <span className="text-xs font-bold text-teal-700 dark:text-teal-300">fade-down</span>
            </div>
          </ScrollAnimation>
          <ScrollAnimation variant="fade-left" delay={200}>
            <div className="rounded-xl border border-teal-500/30 bg-teal-500/5 p-4 text-center">
              <span className="text-xs font-bold text-teal-700 dark:text-teal-300">fade-left</span>
            </div>
          </ScrollAnimation>
          <ScrollAnimation variant="fade-right" delay={300}>
            <div className="rounded-xl border border-teal-500/30 bg-teal-500/5 p-4 text-center">
              <span className="text-xs font-bold text-teal-700 dark:text-teal-300">fade-right</span>
            </div>
          </ScrollAnimation>
          <ScrollAnimation variant="zoom-in" delay={400}>
            <div className="rounded-xl border border-teal-500/30 bg-teal-500/5 p-4 text-center">
              <span className="text-xs font-bold text-teal-700 dark:text-teal-300">zoom-in</span>
            </div>
          </ScrollAnimation>
        </div>
      </section>

      {/* 1. Buttons */}
      <section className="space-y-4">
        <h2 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
          <span>1. Buttons & Action Triggers</span>
          <span className="text-xs font-normal text-[var(--text-muted)]">
            (Primary, Secondary, Outline, Ghost, Danger)
          </span>
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" leftIcon={<Calendar className="h-4 w-4" />}>
            Primary Action
          </Button>
          <Button variant="secondary">Secondary Action</Button>
          <Button variant="outline" rightIcon={<Send className="h-4 w-4" />}>
            Outline Action
          </Button>
          <Button variant="ghost">Ghost Action</Button>
          <Button variant="danger" leftIcon={<Trash2 className="h-4 w-4" />}>
            Destructive
          </Button>
          <Button
            variant="primary"
            isLoading={btnLoading}
            onClick={() => {
              setBtnLoading(true);
              setTimeout(() => setBtnLoading(false), 2000);
            }}
          >
            {btnLoading ? 'Processing...' : 'Click for Loading State'}
          </Button>
        </div>
      </section>

      {/* 2. Form Inputs */}
      <section className="space-y-4">
        <h2 className="text-base font-bold text-[var(--text-primary)]">
          2. Form Controls & Validation
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Input
            label="Patient Email (Start Icon)"
            type="email"
            placeholder="patient@example.com"
            startIcon={<Mail className="h-4 w-4" />}
            helperText="We will send appointment notifications here."
          />
          <Input
            label="Search Clinical Guidelines (Invalid State)"
            placeholder="Type search terms..."
            startIcon={<Search className="h-4 w-4" />}
            error="Query must not contain restricted characters."
          />
          <div className="md:col-span-2">
            <Textarea
              label="Describe when you want to visit (M1 Intent Text)"
              placeholder="e.g. Next week morning or Tuesday afternoon with Dr. Sample"
              maxChars={300}
              value={sampleText}
              onChange={(e) => setSampleText(e.target.value)}
              helperText="Character counter linked with ARIA live region."
            />
          </div>
        </div>
      </section>

      {/* 3. Radix Select & Radio Group */}
      <section className="space-y-4">
        <h2 className="text-base font-bold text-[var(--text-primary)]">
          3. Accessible Select & Choice RadioGroup
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-2">
            <label htmlFor="demo-select-trigger" className="text-xs font-semibold text-[var(--text-primary)]">
              Doctor Selection (Radix Select Primitive)
            </label>
            <Select value={selectVal} onValueChange={setSelectVal}>
              <SelectTrigger id="demo-select-trigger">
                <SelectValue placeholder="Select a physician..." />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectLabel>Available Specialists</SelectLabel>
                  <SelectItem value="doc_003">Dr. Demo Sample (Internal Medicine)</SelectItem>
                  <SelectItem value="doc_004">Dr. Sarah Smith (Cardiology)</SelectItem>
                  <SelectItem value="doc_005">Dr. Ahmed Hassan (Endocrinology)</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <span className="text-xs font-semibold text-[var(--text-primary)]">
              Follow-up Symptom Choice (M11 / M12)
            </span>
            <RadioGroup value={radioVal} onValueChange={setRadioVal} className="grid grid-cols-3 gap-2">
              <label htmlFor="choice-better" className="flex items-center gap-2 rounded-lg border border-[var(--border-default)] p-3 cursor-pointer hover:bg-[var(--surface-subtle)] focus-ring">
                <RadioGroupItem value="better" id="choice-better" />
                <span className="text-xs font-semibold">Better</span>
              </label>
              <label htmlFor="choice-same" className="flex items-center gap-2 rounded-lg border border-[var(--border-default)] p-3 cursor-pointer hover:bg-[var(--surface-subtle)] focus-ring">
                <RadioGroupItem value="same" id="choice-same" />
                <span className="text-xs font-semibold">The same</span>
              </label>
              <label htmlFor="choice-worse" className="flex items-center gap-2 rounded-lg border border-[var(--border-default)] p-3 cursor-pointer hover:bg-[var(--surface-subtle)] focus-ring">
                <RadioGroupItem value="worse" id="choice-worse" />
                <span className="text-xs font-semibold">Worse</span>
              </label>
            </RadioGroup>
          </div>
        </div>
      </section>

      {/* 4. Status Badges (Color + Icon + Text) */}
      <section className="space-y-4">
        <h2 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
          <span>4. Healthcare Status Badges</span>
          <span className="text-xs font-normal text-[var(--text-muted)]">
            (Never color alone: Color + Icon + Text)
          </span>
        </h2>
        <div className="flex flex-wrap gap-2">
          {healthcareStatuses.map((st) => (
            <StatusBadge key={st} status={st} />
          ))}
        </div>
      </section>

      {/* 5. Toasts & Dialogs */}
      <section className="space-y-4">
        <h2 className="text-base font-bold text-[var(--text-primary)]">
          5. Notifications (Toasts) & Modals (Dialog)
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="outline"
            onClick={() => toast.success('Appointment Confirmed', 'Your visit with Dr. Sample is scheduled for 9 Nov at 09:00.')}
          >
            Trigger Success Toast
          </Button>
          <Button
            variant="outline"
            onClick={() => toast.error('Slot Taken', 'Another patient just booked this slot. Please choose another.')}
          >
            Trigger Error Toast
          </Button>
          <Button
            variant="outline"
            onClick={() => toast.warning('Reminder Snoozed', 'Medication reminder snoozed for 15 minutes.')}
          >
            Trigger Warning Toast
          </Button>

          {/* Accessible Dialog */}
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="danger">Open Cancel Dialog (M5 Demo)</Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Cancel Appointment apt_0001?</DialogTitle>
                <DialogDescription>
                  Are you sure you want to cancel your appointment with Dr. Demo Sample? This will release your time slot and cancel your 24-hour reminder.
                </DialogDescription>
              </DialogHeader>
              <div className="rounded-lg bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
                This action adheres to contract M5 and will return status <code>cancelled</code>.
              </div>
              <DialogFooter>
                <DialogClose asChild>
                  <Button variant="secondary">Keep Appointment</Button>
                </DialogClose>
                <Button
                  variant="danger"
                  onClick={() => toast.info('Cancelled', 'Appointment cancelled successfully.')}
                >
                  Yes, Cancel Appointment
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      </section>

      {/* 6. Tabs & Accordion */}
      <section className="space-y-4">
        <h2 className="text-base font-bold text-[var(--text-primary)]">
          6. Tabs & Sources Accordion
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Appointments Tabs (M4)</CardTitle>
              <CardDescription>Radix Tabs with accessible keyboard navigation</CardDescription>
            </CardHeader>
            <CardContent>
              <Tabs defaultValue="upcoming">
                <TabsList className="w-full grid grid-cols-3">
                  <TabsTrigger value="upcoming">Upcoming (2)</TabsTrigger>
                  <TabsTrigger value="past">Past (5)</TabsTrigger>
                  <TabsTrigger value="cancelled">Cancelled (1)</TabsTrigger>
                </TabsList>
                <TabsContent value="upcoming" className="text-xs text-[var(--text-secondary)] p-2">
                  Displaying 2 active upcoming booked appointments.
                </TabsContent>
                <TabsContent value="past" className="text-xs text-[var(--text-secondary)] p-2">
                  Displaying completed patient visits history.
                </TabsContent>
                <TabsContent value="cancelled" className="text-xs text-[var(--text-secondary)] p-2">
                  Displaying 1 cancelled appointment.
                </TabsContent>
              </Tabs>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Source Guidelines Accordion (N8/N10)</CardTitle>
              <CardDescription>Verified clinical source citations</CardDescription>
            </CardHeader>
            <CardContent>
              <Accordion type="single" collapsible className="w-full">
                <AccordionItem value="source-1">
                  <AccordionTrigger>WHO Diabetes Diagnostic Criteria (2023)</AccordionTrigger>
                  <AccordionContent>
                    Cited from page 14: &ldquo;HbA1c reflects average plasma glucose over previous 8 to 12 weeks. Threshold 6.5% confirms diagnosis.&rdquo;
                  </AccordionContent>
                </AccordionItem>
                <AccordionItem value="source-2">
                  <AccordionTrigger>ADA Clinical Practice Recommendations</AccordionTrigger>
                  <AccordionContent>
                    Cited from page 28: &ldquo;Quarterly HbA1c testing recommended for patients whose therapy has changed or who are not meeting goals.&rdquo;
                  </AccordionContent>
                </AccordionItem>
              </Accordion>
            </CardContent>
          </Card>
        </div>
      </section>

      {/* 7. Stepper & DateRangePicker */}
      <section className="space-y-4">
        <h2 className="text-base font-bold text-[var(--text-primary)]">
          7. Booking Stepper & Date Range Picker
        </h2>
        <Card>
          <CardContent className="space-y-6 pt-5">
            <Stepper
              steps={demoSteps}
              currentStepIndex={stepperStep}
              onStepClick={(idx) => setStepperStep(idx)}
            />
            <div className="flex gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={stepperStep <= 0}
                onClick={() => setStepperStep((prev) => Math.max(0, prev - 1))}
              >
                Previous Step
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={stepperStep >= demoSteps.length - 1}
                onClick={() => setStepperStep((prev) => Math.min(demoSteps.length - 1, prev + 1))}
              >
                Next Step
              </Button>
            </div>

            <div className="pt-4 border-t border-[var(--border-default)]">
              <DateRangePicker
                value={dateRange}
                onChange={setDateRange}
              />
            </div>
          </CardContent>
        </Card>
      </section>

      {/* 8. Audio Player & Transcript */}
      <section className="space-y-4">
        <h2 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
          <span>8. AudioPlayer & TranscriptView (S1, M9, N8)</span>
          <span className="text-xs font-normal text-[var(--text-muted)]">
            (Mandatory A11y: Transcript beside every audio, 0.75x–2x speed, keyboard shortcuts)
          </span>
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <AudioPlayer
            src="https://actions.google.com/sounds/v1/alarms/beep_short.ogg"
            title="Medication Reminder Audio Narration"
          />
          <TranscriptView
            transcript="It is time for your evening medication. Please take Demo-Drug 10 milligrams with water after eating."
            title="Spoken Transcript (Arabic & English Synchronized)"
          />
        </div>
      </section>

      {/* 9. Dropzone & Phone Simulator */}
      <section className="space-y-4">
        <h2 className="text-base font-bold text-[var(--text-primary)]">
          9. Guidelines Dropzone & Privacy Phone Simulator
        </h2>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          <Card>
            <CardHeader>
              <CardTitle>Documents Ingestion Dropzone (N2)</CardTitle>
              <CardDescription>Keyboard accessible upload for PDF, DOCX, TXT guidelines</CardDescription>
            </CardHeader>
            <CardContent>
              <Dropzone
                selectedFile={selectedFile}
                onFileSelect={setSelectedFile}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Lock-Screen Privacy Simulator (M9 Rule)</CardTitle>
              <CardDescription>
                Demonstrates that lock screen displays only generic text without drug names or diagnoses
              </CardDescription>
            </CardHeader>
            <CardContent className="flex justify-center">
              <PhoneFrame
                lockScreenText="You have a reminder in MedAssist"
                unlockedTitle="Time for your evening medication"
                unlockedBody="Take Demo-Drug 10 mg with water"
                icon={<Pill className="h-6 w-6" />}
                actions={
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => toast.success('Acknowledged', 'Marked Demo-Drug as taken.')}
                      className="flex-1 rounded-lg bg-teal-600 py-1.5 text-xs font-bold text-white shadow-xs"
                    >
                      Taken
                    </button>
                    <button
                      type="button"
                      onClick={() => toast.warning('Snoozed', 'Reminder snoozed for 15 minutes.')}
                      className="flex-1 rounded-lg bg-white/20 py-1.5 text-xs font-bold text-white"
                    >
                      Snooze 15m
                    </button>
                  </div>
                }
              />
            </CardContent>
          </Card>
        </div>
      </section>

      {/* 10. Tooltip & Pagination */}
      <section className="space-y-4">
        <h2 className="text-base font-bold text-[var(--text-primary)]">
          10. Tooltip & Pagination
        </h2>
        <div className="flex items-center gap-4">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-default)] text-[var(--text-muted)] hover:text-[var(--text-primary)] focus-ring"
                aria-label="Clinical information helper"
              >
                <HelpCircle className="h-4 w-4" />
              </button>
            </TooltipTrigger>
            <TooltipContent>
              <span>AI summaries require doctor sign-off before entering patient record.</span>
            </TooltipContent>
          </Tooltip>
          <span className="text-xs text-[var(--text-secondary)]">Hover or focus the icon for accessible tooltip</span>
        </div>

        <Pagination
          currentPage={page}
          totalPages={5}
          totalItems={42}
          onPageChange={setPage}
        />
      </section>
    </div>
  );
};

export default DevComponentsPage;
