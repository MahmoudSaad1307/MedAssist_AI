-- Karim: safety & review additions. Additive; safe to run twice.

-- 1. Alerts: remember what raised an alert, so one problem never makes two open alerts
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS source_type TEXT;
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS source_id   TEXT;
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS rule_id     TEXT;
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS detected_by TEXT NOT NULL DEFAULT 'rule';

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'alerts_detected_by_check') THEN
    ALTER TABLE alerts ADD CONSTRAINT alerts_detected_by_check CHECK (detected_by IN ('rule', 'ai', 'manual'));
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_alerts_open_dedupe
  ON alerts (source_type, source_id, rule_id)
  WHERE status IN ('open', 'acknowledged') AND source_id IS NOT NULL AND rule_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_alerts_patient ON alerts (patient_id, created_at DESC);

-- 2. Keyword and trend rules (numeric rules stay in the team's rules_config table)
CREATE TABLE IF NOT EXISTS safety_text_rules (
    rule_id   TEXT PRIMARY KEY,
    rule_type TEXT NOT NULL CHECK (rule_type IN ('keyword', 'trend')),
    name_ar   TEXT NOT NULL,
    name_en   TEXT NOT NULL,
    config    JSONB NOT NULL,
    priority  TEXT NOT NULL CHECK (priority IN ('routine', 'elevated', 'urgent')),
    is_active BOOLEAN NOT NULL DEFAULT TRUE
);

-- 3. Starter rules. A doctor must review these before real use.
INSERT INTO rules_config (rule_id, rule_name_ar, rule_name_en, parameter, operator, threshold, unit, priority)
VALUES ('rule_bp_systolic_urgent',
        U&'\0636\063A\0637 \0627\0644\062F\0645 \0627\0644\0627\0646\0642\0628\0627\0636\064A \0645\0631\062A\0641\0639 \062C\062F\064B\0627',
        'Systolic blood pressure very high', 'bp_systolic', 'gte', 180, 'mmHg', 'urgent')
ON CONFLICT (rule_id) DO NOTHING;

INSERT INTO safety_text_rules (rule_id, rule_type, name_ar, name_en, config, priority) VALUES
  ('rule_followup_worse', 'trend',
   U&'\0627\0644\0645\0631\064A\0636 \064A\0641\064A\062F \0628\0623\0646 \062D\0627\0644\062A\0647 \0623\0633\0648\0623',
   'Patient reports they feel worse',
   '{"question_id": "q1", "choice": "worse"}'::jsonb, 'elevated'),
  ('rule_urgent_words_en', 'keyword',
   U&'\0623\0639\0631\0627\0636 \0639\0627\062C\0644\0629 \0641\064A \0643\0644\0627\0645 \0627\0644\0645\0631\064A\0636',
   'Urgent symptom words in patient text',
   $j${"language": "en", "keywords": ["chest pain", "can't breathe", "fainted", "short of breath", "shortness of breath", "passed out", "severe bleeding", "vomiting blood", "slurred speech", "want to die", "kill myself"]}$j$::jsonb,
   'urgent'),
  ('rule_urgent_words_ar', 'keyword',
   U&'\0623\0639\0631\0627\0636 \0639\0627\062C\0644\0629 \0641\064A \0643\0644\0627\0645 \0627\0644\0645\0631\064A\0636',
   'Urgent symptom words in patient text (Arabic)',
   $j${"language": "ar", "keywords": ["\u0623\u0644\u0645 \u0641\u064a \u0627\u0644\u0635\u062f\u0631", "\u0644\u0627 \u0623\u0633\u062a\u0637\u064a\u0639 \u0627\u0644\u062a\u0646\u0641\u0633", "\u0636\u064a\u0642 \u0641\u064a \u0627\u0644\u062a\u0646\u0641\u0633", "\u0625\u063a\u0645\u0627\u0621", "\u0623\u063a\u0645\u064a \u0639\u0644\u064a", "\u0646\u0632\u064a\u0641 \u0634\u062f\u064a\u062f", "\u0642\u064a\u0621 \u062f\u0645"]}$j$::jsonb,
   'urgent')
ON CONFLICT (rule_id) DO UPDATE SET
  name_ar = EXCLUDED.name_ar, name_en = EXCLUDED.name_en,
  config = EXCLUDED.config, priority = EXCLUDED.priority;