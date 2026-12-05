import React, { useEffect, useState } from 'react';
import { Sliders, CheckCircle2 } from 'lucide-react';
import { usePreferencesStore } from '@/core/preferences/preferences.store';
import { getErrorMessage } from '@/core/api/error-messages';
import { clinicApi } from '@/features/clinic/api/clinic.api';
import type { SafetyRule } from '@/features/clinic/mocks/clinic.data';

const SafetyRulesPage: React.FC = () => {
  const { language } = usePreferencesStore();
  const isAr = language === 'ar';
  const [rules, setRules] = useState<SafetyRule[]>([]);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    clinicApi
      .getRules()
      .then(setRules)
      .catch((err) => setErrorMsg(getErrorMessage(err)));
  }, []);

  const handleSaveRule = async (rule: SafetyRule) => {
    setErrorMsg(null);
    try {
      const updated = await clinicApi.updateRule(rule.rule_id, rule.threshold, rule.is_active);
      setRules((prev) => prev.map((r) => (r.rule_id === rule.rule_id ? updated : r)));
      setSavedId(rule.rule_id);
      setTimeout(() => setSavedId(null), 2500);
    } catch (err) {
      setErrorMsg(getErrorMessage(err));
    }
  };

  return (
    <div className="space-y-6 text-start">
      <div className="border-b border-[var(--border-default)] pb-4">
        <h1 className="text-2xl font-extrabold flex items-center gap-2">
          <Sliders className="h-6 w-6 text-teal-600" />
          <span>{isAr ? 'قواعد السلامة والعتبات السريرية (rules_config)' : 'Clinical Safety Rules'}</span>
        </h1>
        <p className="text-xs text-[var(--text-secondary)] mt-1">
          {isAr
            ? 'تعمل هذه القواعد الحتمية بالتوازي مع الذكاء الاصطناعي، ولا يمكن للذكاء الاصطناعي خفض أولوية أي إنذار تحدده هذه العتبات.'
            : 'Deterministic rules run alongside AI classification; AI can never lower a rule-based priority.'}
        </p>
      </div>

      {errorMsg && (
        <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs font-semibold text-rose-700 dark:text-rose-300">
          {errorMsg}
        </div>
      )}

      <div className="grid gap-4">
        {rules.map((rule) => (
          <div key={rule.rule_id} className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span
                  className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                    rule.priority === 'urgent' ? 'bg-red-600 text-white' : 'bg-amber-600 text-white'
                  }`}
                >
                  {rule.priority === 'urgent' ? (isAr ? 'عاجل' : 'URGENT') : isAr ? 'مرتفع' : 'ELEVATED'}
                </span>
                <h2 className="text-sm font-bold">{isAr ? rule.rule_name_ar : rule.rule_name_en}</h2>
              </div>
              <p className="text-xs text-[var(--text-muted)] font-mono">
                {rule.parameter} ({rule.operator}) — {rule.unit}
              </p>
            </div>

            <div className="flex items-center gap-3">
              <input
                type="number"
                step="0.1"
                value={rule.threshold}
                onChange={(e) =>
                  setRules((prev) =>
                    prev.map((r) =>
                      r.rule_id === rule.rule_id ? { ...r, threshold: Number(e.target.value) } : r
                    )
                  )
                }
                className="h-10 w-24 rounded-xl border border-[var(--border-default)] bg-[var(--surface-page)] px-3 text-sm font-mono"
              />
              <button
                type="button"
                onClick={() => handleSaveRule(rule)}
                className="h-10 rounded-xl bg-teal-600 px-4 text-xs font-bold text-white hover:bg-teal-500"
              >
                {isAr ? 'تحديث' : 'Update'}
              </button>
              {savedId === rule.rule_id && <CheckCircle2 className="h-4 w-4 text-emerald-600" />}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default SafetyRulesPage;
