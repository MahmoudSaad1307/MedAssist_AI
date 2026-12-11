import React, { useRef, useState } from 'react';
import { Sparkles, CheckCircle2, AlertTriangle, Send, Loader2 } from 'lucide-react';
import { useAuthStore } from '@/core/auth/auth.store';
import { usePreferencesStore } from '@/core/preferences/preferences.store';
import { getErrorMessage } from '@/core/api/error-messages';
import { clinicApi } from '@/features/clinic/api/clinic.api';
import { VoiceInputButton } from '@/shared/ui/VoiceInputButton';
import { appendSpokenText } from '@/shared/utils/speech-to-text';

interface ExtractedSymptom {
  symptom: string;
  duration: string;
  severity: string;
  pattern: string;
}

const SymptomIntakePage: React.FC = () => {
  const { user } = useAuthStore();
  const { language } = usePreferencesStore();
  const isAr = language === 'ar';
  const patientId = user?.patient_id ?? '';

  const [text, setText] = useState('');
  const [extracted, setExtracted] = useState<ExtractedSymptom[] | null>(null);
  const [questions, setQuestions] = useState<string[]>([]);
  const [followUpAnswer, setFollowUpAnswer] = useState('');
  const [submittedMsg, setSubmittedMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const confirmation = useRef<{ payload: string; id: string } | null>(null);

  const handleExtract = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || !patientId) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await clinicApi.extractSymptoms(patientId, text, isAr ? 'ar' : 'en');
      setExtracted(res.symptoms);
      setQuestions(res.follow_up_questions);
    } catch (err) {
      setErrorMsg(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const handleConfirm = async () => {
    if (!extracted || !patientId) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const fullText = followUpAnswer ? `${text}\nإجابة المتابعة: ${followUpAnswer}` : text;
      const payload = {
        patient_id: patientId,
        confirmed_text: fullText,
        symptoms: extracted.map((symptom) => ({ ...symptom })),
      };
      const serialized = JSON.stringify(payload);
      if (confirmation.current?.payload !== serialized) {
        confirmation.current = { payload: serialized, id: crypto.randomUUID() };
      }
      const res = await clinicApi.confirmSymptoms({ ...payload, submission_id: confirmation.current.id });
      confirmation.current = null;
      setSubmittedMsg(res.safety.label_ar);
    } catch (err) {
      setErrorMsg(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-6 text-start">
      <div className="border-b border-[var(--border-default)] pb-4">
        <h1 className="text-2xl font-extrabold text-[var(--text-primary)]">
          {isAr ? 'تسجيل الأعراض قبل الزيارة' : 'Pre-Visit Symptom Intake'}
        </h1>
        <p className="text-xs text-[var(--text-secondary)] mt-1">
          {isAr
            ? 'صف أعراضك بالصوت أو الكتابة. يمكنك مراجعة وتعديل كل الحقول قبل إرسالها للطبيب.'
            : 'Describe your symptoms by voice or text. Every field is editable before you confirm.'}
        </p>
      </div>

      {errorMsg && (
        <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs font-semibold text-rose-700 dark:text-rose-300">
          {errorMsg}
        </div>
      )}

      {submittedMsg ? (
        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-6 space-y-3 text-center">
          <CheckCircle2 className="h-10 w-10 text-emerald-600 mx-auto" />
          <h2 className="text-lg font-bold">{isAr ? 'تم إرسال تقرير الأعراض للمراجعة' : 'Symptom Report Saved'}</h2>
          <p className="text-xs text-[var(--text-secondary)]">{submittedMsg}</p>
          <button
            type="button"
            onClick={() => {
              setSubmittedMsg(null);
              setExtracted(null);
              setText('');
              setFollowUpAnswer('');
            }}
            className="rounded-xl bg-teal-600 px-5 py-2 text-xs font-bold text-white hover:bg-teal-500"
          >
            {isAr ? 'تسجيل أعراض أخرى' : 'Report New Symptoms'}
          </button>
        </div>
      ) : (
        <>
          <form onSubmit={handleExtract} className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <label htmlFor="symptom-text" className="text-sm font-bold">
                {isAr ? 'وصف الأعراض' : 'Describe Your Symptoms'}
              </label>
              <VoiceInputButton
                language={isAr ? 'ar' : 'en'}
                onText={(spoken) => setText((current) => appendSpokenText(current, spoken))}
                disabled={loading}
              />
            </div>

            <textarea
              id="symptom-text"
              rows={4}
              required
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={
                isAr
                  ? 'مثال: أشعر بدوار خفيف وصداع منذ ٣ أيام، خاصة في الصباح...'
                  : 'Example: Mild dizziness and headache for 3 days...'
              }
              className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-page)] p-3.5 text-sm focus:border-teal-500 focus:outline-none"
            />

            <p className="text-[11px] text-[var(--text-muted)]">
              {isAr
                ? 'ملاحظة: يتم التخلص من التسجيل الصوتي الخام بعد التفريغ مباشرة، ويُحفظ النص المؤكد فقط.'
                : 'Privacy note: Raw voice recordings are discarded after transcription; only confirmed text is kept.'}
            </p>

            <button
              type="submit"
              disabled={loading || !text.trim()}
              className="inline-flex h-11 items-center gap-2 rounded-xl bg-teal-600 px-5 text-xs font-bold text-white hover:bg-teal-500 disabled:opacity-60"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              <span>{loading ? (isAr ? 'جاري التنظيم...' : 'Structuring...') : isAr ? 'تنظيم الأعراض ومراجعتها' : 'Structure & Review Symptoms'}</span>
            </button>
          </form>

          {extracted && (
            <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-6 space-y-5">
              <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300 text-xs font-bold">
                <AlertTriangle className="h-4 w-4" />
                <span>
                  {isAr
                    ? 'يرجى مراجعة البيانات المنظمة وتعديل أي حقل غير دقيق قبل الإرسال للطبيب:'
                    : 'Please review and edit the structured fields before confirming:'}
                </span>
              </div>

              {extracted.map((item, idx) => (
                <div key={idx} className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl bg-[var(--surface-subtle)] p-4">
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">{isAr ? 'العَرَض' : 'Symptom'}</label>
                    <input
                      value={item.symptom}
                      onChange={(e) => {
                        const copy = [...extracted];
                        copy[idx] = { ...item, symptom: e.target.value };
                        setExtracted(copy);
                      }}
                      className="h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-3 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">{isAr ? 'المدة' : 'Duration'}</label>
                    <input
                      value={item.duration}
                      onChange={(e) => {
                        const copy = [...extracted];
                        copy[idx] = { ...item, duration: e.target.value };
                        setExtracted(copy);
                      }}
                      className="h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-3 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">{isAr ? 'الشدة' : 'Severity'}</label>
                    <input
                      value={item.severity}
                      onChange={(e) => {
                        const copy = [...extracted];
                        copy[idx] = { ...item, severity: e.target.value };
                        setExtracted(copy);
                      }}
                      className="h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-3 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">{isAr ? 'النمط' : 'Pattern'}</label>
                    <input
                      value={item.pattern}
                      onChange={(e) => {
                        const copy = [...extracted];
                        copy[idx] = { ...item, pattern: e.target.value };
                        setExtracted(copy);
                      }}
                      className="h-9 w-full rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-3 text-xs"
                    />
                  </div>
                </div>
              ))}

              {questions.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-bold text-[var(--text-primary)]">
                    {isAr ? 'أسئلة متابعة مقترحة لتوضيح الحالة:' : 'Suggested follow-up questions:'}
                  </p>
                  <ul className="list-disc list-inside text-xs text-[var(--text-secondary)] space-y-1">
                    {questions.map((q, i) => (
                      <li key={i}>{q}</li>
                    ))}
                  </ul>
                  <input
                    value={followUpAnswer}
                    onChange={(e) => setFollowUpAnswer(e.target.value)}
                    placeholder={isAr ? 'أضف إجابتك هنا (اختياري)...' : 'Add your answer (optional)...'}
                    className="h-10 w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-page)] px-3 text-xs"
                  />
                </div>
              )}

              <button
                type="button"
                onClick={handleConfirm}
                disabled={loading}
                className="inline-flex h-11 items-center gap-2 rounded-xl bg-emerald-600 px-6 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-60 transition"
              >
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                <span>{loading ? (isAr ? 'جاري الإرسال...' : 'Sending...') : isAr ? 'تأكيد وإرسال للطبيب' : 'Confirm & Send to Doctor'}</span>
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default SymptomIntakePage;
