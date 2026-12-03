SET TIME ZONE 'Africa/Cairo';

CREATE TEMP TABLE new_rules (name text, description text, config jsonb);

INSERT INTO new_rules (name, description, config) VALUES
  ('urgent_symptom_words_ar',
   'Urgent symptom keywords in free text (Arabic)',
   $j${"language": "ar", "keywords": ["\u0623\u0644\u0645 \u0641\u064a \u0627\u0644\u0635\u062f\u0631", "\u0644\u0627 \u0623\u0633\u062a\u0637\u064a\u0639 \u0627\u0644\u062a\u0646\u0641\u0633", "\u0636\u064a\u0642 \u0641\u064a \u0627\u0644\u062a\u0646\u0641\u0633", "\u0625\u063a\u0645\u0627\u0621", "\u0623\u063a\u0645\u064a \u0639\u0644\u064a", "\u0646\u0632\u064a\u0641 \u0634\u062f\u064a\u062f", "\u0642\u064a\u0621 \u062f\u0645"]}$j$::jsonb),
  ('urgent_symptom_words_en_extra',
   'More urgent symptom keywords in free text (English)',
   $j${"language": "en", "keywords": ["short of breath", "shortness of breath", "passed out", "severe bleeding", "vomiting blood", "slurred speech", "want to die", "kill myself"]}$j$::jsonb);

-- add the rules that are missing
INSERT INTO safety_rules (name, description, rule_type, config, severity)
SELECT n.name, n.description, 'keyword', n.config, 'high'
FROM new_rules n
WHERE NOT EXISTS (SELECT 1 FROM safety_rules r WHERE r.name = n.name);

-- and overwrite the keywords of any that already exist
UPDATE safety_rules r SET config = n.config FROM new_rules n WHERE r.name = n.name;

DROP TABLE new_rules;