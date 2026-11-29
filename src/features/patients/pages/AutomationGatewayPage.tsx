import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Server,
  Volume2,
  Cpu,
  Database,
  ShieldCheck,
  Users,
  Stethoscope,
  Play,
  CheckCircle2,
  Sparkles,
} from 'lucide-react';
import { useDevStore } from '@/dev/dev-store';
import { apiClient } from '@/core/api/api-client';
import { AudioPlayer } from '@/shared/ui/AudioPlayer';
import { TranscriptView } from '@/shared/ui/TranscriptView';
import { formatBilingualMedicineTranscript } from '@/shared/utils/bilingual-medicine';

interface TtsResult {
  audio_url: string;
  duration_seconds: number;
  transcript: string;
  language?: string;
}

interface LlmResult {
  output: Record<string, unknown>;
  model: string;
  prompt_version: string;
}

interface EmbedResult {
  vectors: number[][];
  model: string;
  dimensions: number;
}

interface AuditResult {
  audit_id: string | number;
}

const AutomationGatewayPage: React.FC = () => {
  const { language, endpointModes, setEndpointMode } = useDevStore();
  const isAr = language === 'ar';

  // S1: TTS Tester State
  const [ttsText, setTtsText] = useState(
    'حالة المريض مستقرة مع السكري من النوع الثاني وارتفاع ضغط الدم. يُرجى الاستمرار على دواء Metformin HCl بجرعة 500 مليجرام مرتين يومياً مع الطعام.'
  );
  const [ttsLang, setTtsLang] = useState<'en' | 'ar'>('ar');
  const [ttsSpeed, setTtsSpeed] = useState<number>(1.0);
  const [ttsLoading, setTtsLoading] = useState(false);
  const [ttsResult, setTtsResult] = useState<TtsResult | null>(null);

  // S2: LLM Tester State
  const [llmPrompt, setLlmPrompt] = useState(
    'لخّص الحالة السريرية بالعربية مع إبقاء أسماء الأدوية بالإنجليزية: السكري من النوع الثاني، ودواء Metformin HCl 500mg ودواء Lisinopril 10mg يومياً.'
  );
  const [llmLoading, setLlmLoading] = useState(false);
  const [llmResult, setLlmResult] = useState<LlmResult | null>(null);

  // S3: Embeddings Tester State
  const [embedInput, setEmbedInput] = useState(
    'إرشادات العناية بالجروح بعد العمليات والتغذية المناسبة لمرضى السكري'
  );
  const [embedLoading, setEmbedLoading] = useState(false);
  const [embedResult, setEmbedResult] = useState<EmbedResult | null>(null);

  // S5: Audit Tester State
  const [auditAction, setAuditAction] = useState('record.read_aloud');
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditResult, setAuditResult] = useState<AuditResult | null>(null);

  const mahmoudEndpoints = ['P1', 'P2', 'P3', 'P4', 'P5', 'S1', 'S2', 'S3', 'S4', 'S5'];
  const allReal = mahmoudEndpoints.every((id) => endpointModes[id] === 'real');

  const toggleAllMahmoudMode = (mode: 'mock' | 'real') => {
    mahmoudEndpoints.forEach((id) => setEndpointMode(id, mode));
  };

  const handleRunTts = async () => {
    setTtsLoading(true);
    try {
      if (endpointModes.S1 === 'real') {
        const res = await apiClient.post<{ audio_url: string; duration_seconds: number; characters?: number; transcript?: string }>(
          '/api/tts',
          {
            text: ttsText,
            language: ttsLang,
            speed: ttsSpeed,
          },
          { timeoutMs: 60000 }
        );
        setTtsResult({
          audio_url: res.audio_url,
          duration_seconds: res.duration_seconds,
          transcript: formatBilingualMedicineTranscript(res.transcript || ttsText),
          language: ttsLang,
        });
      } else {
        setTtsResult({
          audio_url: 'http://localhost:8000/audio/tts_mock_sample.wav',
          duration_seconds: Math.max(1.5, Number((ttsText.split(/\s+/).length / 2.6).toFixed(2))),
          transcript: formatBilingualMedicineTranscript(ttsText),
          language: ttsLang,
        });
      }
    } finally {
      setTtsLoading(false);
    }
  };

  const handleRunLlm = async () => {
    setLlmLoading(true);
    try {
      if (endpointModes.S2 === 'real') {
        const res = await apiClient.post<LlmResult>(
          '/api/llm',
          {
            workflow_id: 'patient-summarization',
            prompt_version: 'summary_v1',
            system_prompt: 'Return plain-language clinical summary JSON.',
            user_prompt: llmPrompt,
            temperature: 0.2,
          },
          { timeoutMs: 60000 }
        );
        setLlmResult(res);
      } else {
        setLlmResult({
          output: {
            summary:
              'ملخص السجل الطبي المبسط: الحالة مستقرة مع الالتزام بدواء Metformin HCl و Lisinopril وفق تعليمات الطبيب.',
            sections: [
              { heading: 'الحالات الطبية المسجلة', text: 'السكري من النوع الثاني وارتفاع ضغط الدم الأساسي في حالة مستقرة.' },
              {
                heading: 'الأدوية الحالية',
                text: 'يُؤخذ دواء Metformin HCl بجرعة 500 مليجرام مرتين يومياً، ودواء Lisinopril بجرعة 10 مليجرام مرة واحدة صباحاً.',
              },
            ],
          },
          model: 'qwen2.5:7b-instruct',
          prompt_version: 'summary_v1',
        });
      }
    } finally {
      setLlmLoading(false);
    }
  };

  const handleRunEmbed = async () => {
    setEmbedLoading(true);
    try {
      if (endpointModes.S3 === 'real') {
        const res = await apiClient.post<EmbedResult>('/api/embed', {
          texts: [embedInput],
        });
        setEmbedResult(res);
      } else {
        setEmbedResult({
          vectors: [[0.0412, -0.0891, 0.1244, 0.0319, -0.0542, 0.0981, 0.0173, -0.0628]],
          model: 'nomic-embed-text',
          dimensions: 768,
        });
      }
    } finally {
      setEmbedLoading(false);
    }
  };

  const handleRunAudit = async () => {
    setAuditLoading(true);
    try {
      if (endpointModes.S5 === 'real') {
        const res = await apiClient.post<AuditResult>('/api/audit', {
          actor: 'gateway_console_test',
          action: auditAction,
          workflow_id: 'record-readaloud',
          entity_type: 'patient',
          entity_id: 'pat_001',
        });
        setAuditResult(res);
      } else {
        setAuditResult({
          audit_id: `aud_${Math.random().toString(36).slice(2, 10)}`,
        });
      }
    } finally {
      setAuditLoading(false);
    }
  };

  return (
    <div className="space-y-6 text-start">
      {/* Mahmoud Feature Navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/patients"
            className="inline-flex min-h-[38px] items-center gap-2 rounded-xl px-3.5 py-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-primary)] transition"
          >
            <Users className="h-4 w-4 text-teal-600 dark:text-teal-400" />
            <span>{isAr ? '① سجل المرضى (P1–P2)' : '① Patient Registry (P1–P2)'}</span>
          </Link>
          <Link
            to="/patients/pat_001"
            className="inline-flex min-h-[38px] items-center gap-2 rounded-xl px-3.5 py-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-primary)] transition"
          >
            <Volume2 className="h-4 w-4 text-teal-600 dark:text-teal-400" />
            <span>
              {isAr
                ? '② & 🔊 التلخيص والقراءة الصوتية (P3–P4, S4)'
                : '② & 🔊 Summary & Read-Aloud (P3–P4, S4)'}
            </span>
          </Link>
          <Link
            to="/patients/briefing"
            className="inline-flex min-h-[38px] items-center gap-2 rounded-xl px-3.5 py-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-primary)] transition"
          >
            <Stethoscope className="h-4 w-4 text-teal-600 dark:text-teal-400" />
            <span>{isAr ? '⑬ الإيجاز اليومي للطبيب (P5)' : '⑬ Daily Doctor Briefing (P5)'}</span>
          </Link>
          <Link
            to="/patients/gateway"
            className="inline-flex min-h-[38px] items-center gap-2 rounded-xl bg-teal-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-xs"
          >
            <Server className="h-4 w-4" />
            <span>{isAr ? '⚙️ بوابة الأتمتة المشتركة (S1–S5)' : '⚙️ Shared Gateway Console (S1–S5)'}</span>
          </Link>
        </div>

        {/* One-Click Live Backend Switcher */}
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold text-[var(--text-muted)]">
            {isAr ? 'وضع نقاط نهاية محمود:' : 'Mahmoud Endpoints Mode:'}
          </span>
          <button
            type="button"
            onClick={() => toggleAllMahmoudMode(allReal ? 'mock' : 'real')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
              allReal
                ? 'bg-emerald-600 text-white shadow-xs hover:bg-emerald-500'
                : 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30 hover:bg-amber-500/25'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>
              {allReal
                ? isAr
                  ? 'متصل بالخادم الفعلي (LIVE :8000)'
                  : 'Connected to Python Server (LIVE :8000)'
                : isAr
                ? 'وضع المحاكاة (اضغط للتبديل إلى الخادم الفعلي :8000)'
                : 'Mock Mode (Click to Connect to Live Python :8000)'}
            </span>
          </button>
        </div>
      </div>

      {/* Header */}
      <div className="space-y-1 border-b border-[var(--border-default)] pb-4">
        <div className="flex items-center gap-2 text-xs font-semibold text-teal-600 dark:text-teal-400">
          <Server className="h-4 w-4" />
          <span>Mahmoud • Shared Gateway Services (S1 TTS • S2 LLM • S3 Embeddings • S4 Approvals • S5 Audit)</span>
        </div>
        <h1 className="text-2xl font-bold text-[var(--text-primary)]">
          {isAr
            ? 'وحدة تحكم خدمات الأتمتة المشتركة (بوابة Python FastAPI)'
            : 'Shared Automation Gateway Console (S1 – S5)'}
        </h1>
        <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
          {isAr
            ? 'اختبر خدمات الصوت (TTS)، الذكاء الاصطناعي المهيكل (LLM)، التضمينات المتجهة (Embeddings)، وسجل التدقيق السريري مباشرة من المتصفح.'
            : 'Interactively test the shared microservices built for the entire team: Piper/WAV TTS (S1), JSON-Schema LLM (S2), 768-dim Embeddings (S3), Approval Gate (S4), and Clinical Audit Trail (S5).'}
        </p>
      </div>

      {/* 2x2 Interactive Tester Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* S1: Text-to-Speech (POST /api/tts) */}
        <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 space-y-4 shadow-xs">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
            <div className="flex items-center gap-2">
              <Volume2 className="h-5 w-5 text-teal-600 dark:text-teal-400" />
              <div>
                <h2 className="text-sm font-bold text-[var(--text-primary)]">
                  S1 — Text-to-Speech Service (POST /api/tts)
                </h2>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Generates 22,050 Hz mono PCM .wav audio + mandatory side-by-side transcript
                </p>
              </div>
            </div>
            <span className="rounded bg-teal-500/10 px-2 py-0.5 font-mono text-[11px] font-bold text-teal-700 dark:text-teal-300">
              {endpointModes.S1 === 'real' ? 'LIVE :8000' : 'MOCK'}
            </span>
          </div>

          <div className="space-y-3">
            <textarea
              rows={2}
              value={ttsText}
              onChange={(e) => setTtsText(e.target.value)}
              aria-label="Text to synthesize into speech"
              className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)] p-3 text-xs text-[var(--text-primary)] focus-ring"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <select
                  value={ttsLang}
                  onChange={(e) => setTtsLang(e.target.value as 'en' | 'ar')}
                  aria-label="TTS Language"
                  className="rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-2.5 py-1.5 text-xs font-semibold"
                >
                  <option value="en">English (en)</option>
                  <option value="ar">Arabic (ar)</option>
                </select>
                <select
                  value={ttsSpeed}
                  onChange={(e) => setTtsSpeed(Number(e.target.value))}
                  aria-label="TTS Speed"
                  className="rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-2.5 py-1.5 text-xs font-semibold"
                >
                  <option value={0.75}>0.75x</option>
                  <option value={1.0}>1.0x</option>
                  <option value={1.25}>1.25x</option>
                  <option value={1.5}>1.5x</option>
                  <option value={2.0}>2.0x</option>
                </select>
              </div>

              <button
                type="button"
                onClick={handleRunTts}
                disabled={ttsLoading}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-500 focus-ring disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" />
                <span>{ttsLoading ? 'Synthesizing...' : 'Run S1 TTS'}</span>
              </button>
            </div>

            {ttsResult && (
              <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/60 p-3">
                <AudioPlayer
                  src={ttsResult.audio_url}
                  transcript={ttsResult.transcript}
                  title={isAr ? 'مخرج الصوت (WAV)' : 'Synthesized WAV Output'}
                />
                <TranscriptView
                  transcript={formatBilingualMedicineTranscript(ttsResult.transcript)}
                  title={
                    isAr
                      ? 'النص المكتوب (يظهر اسم الدواء بالإنجليزية والعربية)'
                      : 'Written Transcript (English & Arabic Medicine Names)'
                  }
                />
                <div className="text-[11px] font-mono text-[var(--text-muted)]">
                  Duration: {ttsResult.duration_seconds}s • URL: {ttsResult.audio_url}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* S2: LLM Structured Completion (POST /api/llm) */}
        <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 space-y-4 shadow-xs">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
            <div className="flex items-center gap-2">
              <Cpu className="h-5 w-5 text-teal-600 dark:text-teal-400" />
              <div>
                <h2 className="text-sm font-bold text-[var(--text-primary)]">
                  S2 — Structured LLM Service (POST /api/llm)
                </h2>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Ollama qwen2.5:7b-instruct + JSON Schema validation & automatic 1x retry
                </p>
              </div>
            </div>
            <span className="rounded bg-teal-500/10 px-2 py-0.5 font-mono text-[11px] font-bold text-teal-700 dark:text-teal-300">
              {endpointModes.S2 === 'real' ? 'LIVE :8000' : 'MOCK'}
            </span>
          </div>

          <div className="space-y-3">
            <textarea
              rows={2}
              value={llmPrompt}
              onChange={(e) => setLlmPrompt(e.target.value)}
              aria-label="Clinical prompt for S2 LLM"
              className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)] p-3 text-xs text-[var(--text-primary)] focus-ring"
            />
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleRunLlm}
                disabled={llmLoading}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-500 focus-ring disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" />
                <span>{llmLoading ? 'Running LLM...' : 'Run S2 LLM'}</span>
              </button>
            </div>

            {llmResult && (
              <pre className="max-h-40 overflow-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-3 text-[11px] font-mono text-[var(--text-primary)]">
                {JSON.stringify(llmResult, null, 2)}
              </pre>
            )}
          </div>
        </div>

        {/* S3: Embeddings Service (POST /api/embed) */}
        <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 space-y-4 shadow-xs">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
            <div className="flex items-center gap-2">
              <Database className="h-5 w-5 text-teal-600 dark:text-teal-400" />
              <div>
                <h2 className="text-sm font-bold text-[var(--text-primary)]">
                  S3 — Embeddings Service (POST /api/embed)
                </h2>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Generates 768-dimensional vectors via nomic-embed-text for Qdrant RAG
                </p>
              </div>
            </div>
            <span className="rounded bg-teal-500/10 px-2 py-0.5 font-mono text-[11px] font-bold text-teal-700 dark:text-teal-300">
              {endpointModes.S3 === 'real' ? 'LIVE :8000' : 'MOCK'}
            </span>
          </div>

          <div className="space-y-3">
            <input
              type="text"
              value={embedInput}
              onChange={(e) => setEmbedInput(e.target.value)}
              aria-label="Text to embed into 768-dim vector"
              className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)] px-3 py-2 text-xs text-[var(--text-primary)] focus-ring"
            />
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleRunEmbed}
                disabled={embedLoading}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-500 focus-ring disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" />
                <span>{embedLoading ? 'Embedding...' : 'Run S3 Embeddings'}</span>
              </button>
            </div>

            {embedResult && (
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-3 text-xs font-mono space-y-1">
                <div className="font-bold text-teal-700 dark:text-teal-300">
                  Model: {embedResult.model} • Dimensions: {embedResult.dimensions}
                </div>
                <div className="text-[11px] text-[var(--text-secondary)] truncate">
                  Sample [0..7]: [{embedResult.vectors[0]?.slice(0, 8).join(', ')} ...]
                </div>
              </div>
            )}
          </div>
        </div>

        {/* S5: Clinical Audit Log (POST /api/audit) */}
        <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 space-y-4 shadow-xs">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-teal-600 dark:text-teal-400" />
              <div>
                <h2 className="text-sm font-bold text-[var(--text-primary)]">
                  S5 — Clinical Audit Log Service (POST /api/audit)
                </h2>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Immutable PHI-free audit log entries in Cairo timezone (+02:00)
                </p>
              </div>
            </div>
            <span className="rounded bg-teal-500/10 px-2 py-0.5 font-mono text-[11px] font-bold text-teal-700 dark:text-teal-300">
              {endpointModes.S5 === 'real' ? 'LIVE :8000' : 'MOCK'}
            </span>
          </div>

          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <select
                value={auditAction}
                onChange={(e) => setAuditAction(e.target.value)}
                aria-label="Select audit event action"
                className="flex-1 rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)] px-3 py-2 text-xs font-mono text-[var(--text-primary)] focus-ring"
              >
                <option value="patient.registered">patient.registered (P1)</option>
                <option value="patient.summarized">patient.summarized (P3)</option>
                <option value="summary.approve">summary.approve (S4)</option>
                <option value="record.read_aloud">record.read_aloud (P4)</option>
                <option value="briefing.generated">briefing.generated (P5)</option>
              </select>

              <button
                type="button"
                onClick={handleRunAudit}
                disabled={auditLoading}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-500 focus-ring disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" />
                <span>{auditLoading ? 'Logging...' : 'Run S5 Audit'}</span>
              </button>
            </div>

            {auditResult && (
              <div className="flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs font-mono text-emerald-800 dark:text-emerald-300">
                <span className="flex items-center gap-1.5 font-bold">
                  <CheckCircle2 className="h-4 w-4" />
                  Audit ID: {auditResult.audit_id}
                </span>
                <span>Status: Recorded (+02:00 Cairo)</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default AutomationGatewayPage;

