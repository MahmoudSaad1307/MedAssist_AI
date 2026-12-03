import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { useFollowupCheckin, useSubmitFollowup } from '../api/followups.queries';
import { followupsApi } from '../api/followups.service';
import { followupKeys } from '../api/followups.keys';
import { ApiError } from '@/core/api/api-error';
import { QueryBoundary } from '@/shared/ui/QueryBoundary';
import { ChoiceQuestion } from '../components/ChoiceQuestion';
import { FreeQuestion } from '../components/FreeQuestion';
import { FollowupConfirmation } from '../components/FollowupConfirmation';
import { YourCheckins } from '../components/YourCheckins';
import { Button } from '@/shared/ui/Button';
import { ArrowLeft, ArrowRight, CheckCircle2, ClipboardCheck } from 'lucide-react';
import { useToast } from '@/shared/ui/use-toast';
import { getErrorMessage } from '@/core/api/error-messages';
import ScrollAnimation from '@/shared/ui/ScrollAnimation';
import type { AnswerItem, InputMethod } from '../models/followup';
import { useCurrentPatientId } from '@/core/auth/current-patient';

/** M12's thank-you in the service's own words, for answers saved while M12 itself answered with an AI error. */
const THANKS = {
  en: 'Thank you. Your doctor will review your answers.',
  ar: 'شكراً لك. سيراجع طبيبك إجاباتك.',
} as const;

const FollowupCheckinPage: React.FC = () => {
  const { t, i18n } = useTranslation('common');
  const isAr = i18n.language === 'ar';
  const patientId = useCurrentPatientId();
  // The check-in to open comes from its link, e.g. /followups?followup_id=fu_0002 (its reminder's button). Without one
  // (the sidebar, the dashboard) the page lists the check-ins waiting for an answer. There used to be a fallback to
  // the demo check-in fu_0001, which said "already answered" about a check-in the patient never opened.
  const [searchParams] = useSearchParams();
  const followupId = searchParams.get('followup_id');

  const checkinQuery = useFollowupCheckin({
    followup_id: followupId ?? '',
    patient_id: patientId,
  });

  const submitMutation = useSubmitFollowup();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, AnswerItem>>({
    q1: {
      question_id: 'q1',
      input_method: 'choice',
      choice: null,
      text: null,
      audio_url: null,
    },
    q2: {
      question_id: 'q2',
      input_method: 'text',
      choice: null,
      text: '',
      audio_url: null,
    },
  });

  const [submitted, setSubmitted] = useState<{ message: string; at: string } | null>(null);

  const handleChoiceSelect = (questionId: string, value: string) => {
    setAnswers((prev) => ({
      ...prev,
      [questionId]: {
        question_id: questionId,
        input_method: 'choice',
        choice: value,
        text: null,
        audio_url: null,
      },
    }));
  };

  const handleFreeChange = (
    questionId: string,
    text: string,
    method: InputMethod,
    audioUrl: string | null
  ) => {
    setAnswers((prev) => ({
      ...prev,
      [questionId]: {
        question_id: questionId,
        input_method: method,
        choice: null,
        text,
        audio_url: audioUrl,
      },
    }));
  };

  const handleSubmit = async () => {
    if (!followupId) return;
    try {
      // Only send questions the patient actually answered.
      const payloadAnswers: AnswerItem[] = Object.values(answers).filter(
        (answer) => answer.choice || answer.text?.trim()
      );

      const res = await submitMutation.mutateAsync({
        followup_id: followupId,
        patient_id: patientId,
        language: isAr ? 'ar' : 'en',
        answers: payloadAnswers,
      });

      setSubmitted({ message: res.confirmation_message, at: new Date().toISOString() });
      toast.success(
        isAr ? 'تم إرسال المتابعة' : 'Check-in Complete',
        isAr ? 'وصلت إجاباتك إلى طبيبك.' : 'Your health update has been submitted to your doctor.'
      );
    } catch (err: unknown) {
      // With the AI down (503) or its summary unusable (502), M12 still saves the answers and the flag (the contract:
      // "save the answers anyway if you can"). So ask M11 before calling it a failure: an answered check-in means the
      // doctor has them, and sending again would only say "already answered".
      if (err instanceof ApiError && (err.code === 'AI_UNAVAILABLE' || err.code === 'AI_INVALID_OUTPUT')) {
        const saved = await followupsApi
          .getFollowup({ followup_id: followupId, patient_id: patientId })
          .catch(() => null);
        if (saved?.status === 'answered') {
          void queryClient.invalidateQueries({ queryKey: followupKeys.all });
          setSubmitted({ message: THANKS[isAr ? 'ar' : 'en'], at: new Date().toISOString() });
          toast.success(
            isAr ? 'تم إرسال المتابعة' : 'Check-in Complete',
            isAr ? 'وصلت إجاباتك إلى طبيبك.' : 'Your health update has been submitted to your doctor.'
          );
          return;
        }
      }
      toast.error(isAr ? 'تعذر الإرسال' : 'Submission Failed', getErrorMessage(err));
    }
  };

  return (
    <div className="space-y-6 max-w-2xl mx-auto">
      {/* Header */}
      <ScrollAnimation variant="fade-down" delay={0}>
      <div className="flex items-center gap-3 border-b border-[var(--border-default)] pb-4 text-start">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-500/10 text-teal-600 dark:text-teal-400 shrink-0">
          <ClipboardCheck className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-xl font-bold text-[var(--text-primary)]">
            {isAr ? 'متابعة الحالة بعد الزيارة السريرية' : 'Post-Visit Follow-Up'}
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            {isAr
              ? 'استبيان صحي سريع لإطلاع فريق الرعاية على تطورات حالتك ومدى تعافيك.'
              : 'A quick health check to update your care team on your recovery progress.'}
          </p>
        </div>
      </div>
      </ScrollAnimation>

      <ScrollAnimation variant="fade-up" delay={150}>
      {submitted ? (
        <FollowupConfirmation message={submitted.message} receivedAt={submitted.at} />
      ) : !followupId ? (
        <YourCheckins patientId={patientId} />
      ) : (
        <QueryBoundary
          query={checkinQuery}
          errorTitle={isAr ? 'استبيان المتابعة غير متاح' : 'Follow-Up Unavailable'}
        >
          {(checkin) => {
            if (checkin.status === 'answered') {
              return (
                <div className="rounded-3xl border border-[var(--border-default)] bg-[var(--surface-card)] p-6 text-center text-sm text-[var(--text-secondary)]">
                  {isAr
                    ? 'لقد أرسلت إجاباتك على هذه المتابعة بالفعل. سيراجعها طبيبك.'
                    : 'You have already answered this check-in. Your doctor will review it.'}
                </div>
              );
            }

            const totalQuestions = checkin.questions.length;
            const currentQ = checkin.questions[currentQuestionIndex];
            const isLastQuestion = currentQuestionIndex === totalQuestions - 1;

            if (!currentQ) return null;

            const isCurrentAnswered =
              currentQ.type === 'choice'
                ? Boolean(answers[currentQ.question_id]?.choice)
                : Boolean(answers[currentQ.question_id]?.text?.trim());

            return (
              <div className="space-y-8">
                {/* Progress Bar & Question Counter */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-[var(--text-secondary)]">
                    <span>
                      {isAr
                        ? `السؤال ${currentQuestionIndex + 1} من ${totalQuestions}`
                        : `Question ${currentQuestionIndex + 1} of ${totalQuestions}`}
                    </span>
                    <span>{Math.round(((currentQuestionIndex + 1) / totalQuestions) * 100)}%</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--surface-subtle)] border border-[var(--border-subtle)]">
                    <div
                      className="h-full bg-teal-600 transition-all duration-300"
                      style={{
                        width: `${((currentQuestionIndex + 1) / totalQuestions) * 100}%`,
                      }}
                    />
                  </div>
                </div>

                {/* Question Content */}
                <ScrollAnimation key={currentQuestionIndex} variant="fade-up" delay={50}>
                  <div className="rounded-3xl border border-[var(--border-default)] bg-[var(--surface-card)] p-6 sm:p-8 shadow-xs">
                    {currentQ.type === 'choice' && currentQ.choices && (
                      <ChoiceQuestion
                        questionText={currentQ.text}
                        choices={currentQ.choices}
                        selectedValue={answers[currentQ.question_id]?.choice || null}
                        onSelect={(val) => handleChoiceSelect(currentQ.question_id, val)}
                      />
                    )}

                    {currentQ.type === 'free' && (
                      <FreeQuestion
                        questionText={currentQ.text}
                        textValue={answers[currentQ.question_id]?.text || ''}
                        inputMethod={answers[currentQ.question_id]?.input_method || 'text'}
                        onChange={(text, method, audioUrl) =>
                          handleFreeChange(currentQ.question_id, text, method, audioUrl)
                        }
                      />
                    )}
                  </div>
                </ScrollAnimation>

                {/* Navigation controls */}
                <div className="flex items-center justify-between pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={currentQuestionIndex === 0}
                    onClick={() => setCurrentQuestionIndex((prev) => Math.max(0, prev - 1))}
                    leftIcon={<ArrowLeft className="h-4 w-4 rtl:rotate-180" />}
                  >
                    {t('actions.back')}
                  </Button>

                  {isLastQuestion ? (
                    <Button
                      type="button"
                      variant="primary"
                      disabled={!isCurrentAnswered}
                      isLoading={submitMutation.isPending}
                      onClick={handleSubmit}
                      rightIcon={<CheckCircle2 className="h-4 w-4" />}
                    >
                      {isAr ? 'إرسال التحديث الصحي' : 'Submit Update'}
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="primary"
                      disabled={!isCurrentAnswered}
                      onClick={() =>
                        setCurrentQuestionIndex((prev) => Math.min(totalQuestions - 1, prev + 1))
                      }
                      rightIcon={<ArrowRight className="h-4 w-4 rtl:rotate-180" />}
                    >
                      {isAr ? 'السؤال التالي' : 'Next Question'}
                    </Button>
                  )}
                </div>
              </div>
            );
          }}
        </QueryBoundary>
      )}
      </ScrollAnimation>
    </div>
  );
};

export default FollowupCheckinPage;
