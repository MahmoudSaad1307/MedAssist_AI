-- UNTESTED local-only synthetic fixture seed; no real patient data.
INSERT INTO medical_documents(document_id,patient_id,file_name,size_bytes,category,user_selected_category,status,uploaded_at,page_count,error_message,processing_step,report_date,idempotency_key,source_file_url,uploaded_by)
VALUES
('doc_demo_001','patient_demo_001','synthetic-cbc-report.pdf',1024,'laboratory','laboratory','needs_review',now(),1,NULL,'complete','2026-11-06','seed-doc-demo','http://mock-gateway:8082/files/synthetic-cbc-report.pdf','reviewer_demo'),
('doc_verified_001','patient_demo_001','synthetic-verified.pdf',512,'laboratory','laboratory','validated',now(),1,NULL,'complete','2026-11-03','seed-doc-verified','http://mock-gateway:8082/files/synthetic-cbc-report.pdf','reviewer_demo'),
('doc_pending_001','patient_demo_001','synthetic-pending.pdf',512,'laboratory','laboratory','needs_review',now(),1,NULL,'complete','2026-11-05','seed-doc-pending','http://mock-gateway:8082/files/synthetic-cbc-report.pdf','reviewer_demo'),
('doc_failed_001','patient_demo_001','synthetic-failed.pdf',512,'laboratory','laboratory','failed',now(),NULL,'Could not download source file','download_failed','2026-11-04','seed-doc-failed','http://mock-gateway:8082/files/synthetic-cbc-report.pdf','reviewer_demo')
ON CONFLICT(document_id) DO NOTHING;
INSERT INTO medical_document_text(document_id,extracted_text) VALUES
('doc_demo_001','Complete Blood Count\nHemoglobin 13.8 g/dL 12.0 - 16.0'),
('doc_pending_001','Complete Blood Count\nHemoglobin 13.8 g/dL 12.0 - 16.0'),
('doc_verified_001','Complete Blood Count\nHemoglobin 13.8 g/dL 12.0 - 16.0')
ON CONFLICT(document_id) DO NOTHING;
INSERT INTO lab_extraction_results(result_id,document_id,patient_id,test_name,canonical_test_key,report_date,value_text,value_number,unit,range_low,range_high,range_text,source_page,source_excerpt,confidence,is_uncertain)
VALUES
('result_demo_001','doc_demo_001','patient_demo_001','Hemoglobin','hemoglobin','2026-11-06','13.8',13.8,'g/dL',12,16,'12.0 - 16.0',1,'Hemoglobin 13.8 g/dL 12.0 - 16.0',0.99,false),
('result_uncertain_001','doc_demo_001','patient_demo_001','White blood cells','white_blood_cells','2026-11-06','7.4',7.4,'10^9/L',4,11,'4.0 - 11.0',1,'White blood cells 7.4 10^9/L 4.0 - 11.0',0.40,true),
('result_flagged_001','doc_demo_001','patient_demo_001','Platelets','platelets','2026-11-06','248',248,'10^9/L',150,400,'150 - 400',1,'Platelets 248 10^9/L 150 - 400',0.98,false),
('result_verified_001','doc_verified_001','patient_demo_001','Hemoglobin','hemoglobin','2026-11-03','13.8',13.8,'g/dL',12,16,'12.0 - 16.0',1,'Hemoglobin 13.8 g/dL 12.0 - 16.0',0.99,false),
('result_reviewed_001','doc_verified_001','patient_demo_001','White blood cells','white_blood_cells','2026-11-03','7.4',7.4,'10^9/L',4,11,'4.0 - 11.0',1,'White blood cells 7.4 10^9/L 4.0 - 11.0',0.99,false),
('result_flaggable_001','doc_verified_001','patient_demo_001','Platelets','platelets','2026-11-03','248',248,'10^9/L',150,400,'150 - 400',1,'Platelets 248 10^9/L 150 - 400',0.99,false),
('result_pending_001','doc_pending_001','patient_demo_001','Hemoglobin','hemoglobin','2026-11-05','13.8',13.8,'g/dL',12,16,'12.0 - 16.0',1,'Hemoglobin 13.8 g/dL 12.0 - 16.0',0.99,false),
('result_mixed_a','doc_demo_001','patient_demo_001','Synthetic marker','mixed_unit_test','2026-11-01','5',5,'mg/dL',1,10,'1 - 10',1,'Synthetic marker 5 mg/dL',0.99,false),
('result_mixed_b','doc_demo_001','patient_demo_001','Synthetic marker','mixed_unit_test','2026-11-02','2',2,'mmol/L',1,10,'1 - 10',1,'Synthetic marker 2 mmol/L',0.99,false)
ON CONFLICT(result_id) DO NOTHING;
INSERT INTO lab_review_state(result_id,status,verified_value_number,verified_unit,verified_low,verified_high,flag_reason,acknowledged_uncertain,reviewed_by,reviewed_at,version)
VALUES
('result_demo_001','pending',NULL,NULL,NULL,NULL,NULL,false,NULL,NULL,1),
('result_uncertain_001','pending',NULL,NULL,NULL,NULL,NULL,false,NULL,NULL,1),
('result_flagged_001','flagged',NULL,NULL,NULL,NULL,'Synthetic QA flag',false,'reviewer_demo',now(),2),
('result_pending_001','pending',NULL,NULL,NULL,NULL,NULL,false,NULL,NULL,1),
('result_verified_001','verified',13.8,'g/dL',12,16,NULL,false,'reviewer_demo',now(),2),
('result_reviewed_001','verified',7.4,'10^9/L',4,11,NULL,false,'reviewer_demo',now(),2),
('result_flaggable_001','pending',NULL,NULL,NULL,NULL,NULL,false,NULL,NULL,1),
('result_mixed_a','verified',5,'mg/dL',1,10,NULL,false,'reviewer_demo',now(),2),
('result_mixed_b','verified',2,'mmol/L',1,10,NULL,false,'reviewer_demo',now(),2)
ON CONFLICT(result_id) DO NOTHING;
INSERT INTO lab_explanation_drafts(explanation_id,patient_id,document_id,language,explanation_text,sources,review_status,reviewed_by,reviewed_at)
VALUES
('explanation_demo_001','patient_demo_001','doc_demo_001','en','Synthetic explanation awaiting reviewer approval.', '[{"document_id":"knowledge_demo_001","title":"Synthetic laboratory reference","organization":"MedAssist Demo","year":2026,"page":1,"topic":"hemoglobin","url":"https://example.invalid/synthetic-reference"}]'::jsonb,'pending',NULL,NULL),
('explanation_approved_001','patient_demo_001','doc_demo_001','en','Approved synthetic explanation.', '[{"document_id":"knowledge_demo_001","title":"Synthetic laboratory reference","organization":"MedAssist Demo","year":2026,"page":1,"topic":"hemoglobin","url":"https://example.invalid/synthetic-reference"}]'::jsonb,'approved','reviewer_demo',now())
ON CONFLICT(explanation_id) DO NOTHING;
