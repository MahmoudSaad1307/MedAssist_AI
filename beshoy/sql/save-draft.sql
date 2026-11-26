-- One parameter (JSON), one statement: draft and alert commit atomically.
-- Migration 04 stores entity identity as patient_id/visit_id, not generic columns.
WITH payload AS (SELECT $1::jsonb AS j),
context AS (
    SELECT p.patient_id, v.visit_id, v.doctor_id
    FROM payload d
    JOIN patients p ON p.patient_id = d.j #>> '{input,patient_id}'
    LEFT JOIN LATERAL (
        SELECT visit_id, doctor_id FROM visits
        WHERE patient_id = p.patient_id
          AND ((d.j #>> '{input,visit_id}') IS NULL
               OR visit_id = d.j #>> '{input,visit_id}')
        ORDER BY visited_at DESC, visit_id LIMIT 1
    ) v ON TRUE
    WHERE ((d.j #>> '{input,visit_id}') IS NULL OR v.visit_id IS NOT NULL)
      AND NOT (d.j ? 'response')
      AND (d.j ->> 'kind' <> 'notes-generate'
           OR v.doctor_id = d.j #>> '{input,doctor_id}')
), draft AS (
    INSERT INTO ai_analysis
        (analysis_id, patient_id, visit_id, doctor_id, kind, language,
         raw_text, result, flagged, model, prompt_version, review_status)
    SELECT d.j ->> 'analysis_id',
        c.patient_id, d.j #>> '{input,visit_id}', c.doctor_id,
        CASE d.j ->> 'kind' WHEN 'notes-generate' THEN 'clinical_note' ELSE 'symptom_report' END,
        d.j #>> '{input,language}',
        COALESCE(d.j #>> '{input,rough_notes}', d.j #>> '{input,raw_text}'),
        CASE d.j ->> 'kind' WHEN 'notes-generate' THEN d.j -> 'output'
             ELSE jsonb_build_object('confirmed_symptoms', d.j #> '{input,confirmed_symptoms}') END,
        COALESCE((d.j #>> '{output,flagged}')::boolean, FALSE),
        d.j ->> 'model', d.j ->> 'prompt_version', 'pending'
    FROM payload d CROSS JOIN context c
    WHERE NOT COALESCE((d.j #>> '{output,flagged}')::boolean, FALSE)
       OR c.doctor_id IS NOT NULL
    ON CONFLICT (analysis_id) DO NOTHING
    RETURNING *
), alert AS (
    INSERT INTO alerts (alert_id, source, patient_id, doctor_id, priority, reason_ar, reason_en, status)
    SELECT 'alt_' || replace(gen_random_uuid()::text, '-', ''),
        'symptoms-confirm', patient_id, doctor_id, 'urgent',
        'بلاغ أعراض يتطلب مراجعة الطبيب؛ هذا تنبيه للمراجعة وليس تشخيصًا.',
        'Symptom report requires clinician review; this is a review flag, not a diagnosis.', 'open'
    FROM draft WHERE flagged
    RETURNING alert_id
)
-- A retry after a committed-but-lost response returns the existing draft ID.
-- Alerts are inserted from newly-created rows only, so a retry cannot duplicate one.
SELECT COALESCE((SELECT analysis_id FROM draft),
                (SELECT a.analysis_id FROM ai_analysis a, payload d
                 WHERE a.analysis_id = d.j ->> 'analysis_id'
                   AND NOT (d.j ? 'response'))) AS analysis_id,
       EXISTS(SELECT 1 FROM context) AS context_exists;
