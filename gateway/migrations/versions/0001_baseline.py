"""Baseline schema covering core tables, lab pipeline, medical knowledge/RAG, and auth tokens.

Zero synthetic demo data is inserted by migrations; use gateway.seeds.demo for local/staging/sandbox.

Revision ID: 0001_baseline
Revises:
Create Date: 2026-12-05
"""
from __future__ import annotations

from alembic import op

revision = "0001_baseline"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute('CREATE EXTENSION IF NOT EXISTS "uuid-ossp";')
    op.execute("CREATE EXTENSION IF NOT EXISTS vector;")

    op.execute(
        """
        CREATE TABLE IF NOT EXISTS specialties (
            specialty_id   TEXT PRIMARY KEY,
            slug           TEXT UNIQUE NOT NULL,
            name_ar        TEXT NOT NULL,
            name_en        TEXT NOT NULL,
            description_ar TEXT NOT NULL,
            description_en TEXT NOT NULL,
            icon_name      TEXT NOT NULL DEFAULT 'Stethoscope',
            display_order  INTEGER NOT NULL DEFAULT 0,
            is_active      BOOLEAN NOT NULL DEFAULT TRUE
        );

        CREATE TABLE IF NOT EXISTS clinic_branches (
            branch_id        TEXT PRIMARY KEY,
            name_ar          TEXT NOT NULL,
            name_en          TEXT NOT NULL,
            city_ar          TEXT NOT NULL,
            city_en          TEXT NOT NULL,
            address_ar       TEXT NOT NULL,
            address_en       TEXT NOT NULL,
            phone            TEXT NOT NULL,
            working_hours_ar TEXT NOT NULL,
            working_hours_en TEXT NOT NULL,
            is_active        BOOLEAN NOT NULL DEFAULT TRUE
        );

        CREATE TABLE IF NOT EXISTS doctors (
            doctor_id   TEXT PRIMARY KEY,
            full_name   TEXT NOT NULL,
            specialty   TEXT NOT NULL,
            email       TEXT,
            phone       TEXT
        );

        ALTER TABLE doctors ADD COLUMN IF NOT EXISTS specialty_id TEXT REFERENCES specialties(specialty_id);
        ALTER TABLE doctors ADD COLUMN IF NOT EXISTS branch_id TEXT REFERENCES clinic_branches(branch_id);
        ALTER TABLE doctors ADD COLUMN IF NOT EXISTS full_name_en TEXT;
        ALTER TABLE doctors ADD COLUMN IF NOT EXISTS title_ar TEXT;
        ALTER TABLE doctors ADD COLUMN IF NOT EXISTS title_en TEXT;
        ALTER TABLE doctors ADD COLUMN IF NOT EXISTS bio_ar TEXT;
        ALTER TABLE doctors ADD COLUMN IF NOT EXISTS bio_en TEXT;
        ALTER TABLE doctors ADD COLUMN IF NOT EXISTS qualifications_ar TEXT;
        ALTER TABLE doctors ADD COLUMN IF NOT EXISTS experience_years INTEGER DEFAULT 8;
        ALTER TABLE doctors ADD COLUMN IF NOT EXISTS consultation_fee INTEGER DEFAULT 350;
        ALTER TABLE doctors ADD COLUMN IF NOT EXISTS languages TEXT[] DEFAULT ARRAY['ar', 'en'];
        ALTER TABLE doctors ADD COLUMN IF NOT EXISTS working_days_ar TEXT DEFAULT 'السبت – الأربعاء';
        ALTER TABLE doctors ADD COLUMN IF NOT EXISTS next_available_slot TEXT;
        ALTER TABLE doctors ADD COLUMN IF NOT EXISTS rating_avg NUMERIC(3,2) DEFAULT 4.80;
        ALTER TABLE doctors ADD COLUMN IF NOT EXISTS rating_count INTEGER DEFAULT 0;
        ALTER TABLE doctors ADD COLUMN IF NOT EXISTS is_accepting_bookings BOOLEAN DEFAULT TRUE;

        CREATE TABLE IF NOT EXISTS doctor_schedules (
            schedule_id  TEXT PRIMARY KEY,
            doctor_id    TEXT NOT NULL REFERENCES doctors(doctor_id) ON DELETE CASCADE,
            day_of_week  INTEGER NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
            start_time   TIME NOT NULL,
            end_time     TIME NOT NULL,
            slot_minutes INTEGER NOT NULL DEFAULT 30,
            is_active    BOOLEAN NOT NULL DEFAULT TRUE
        );

        CREATE TABLE IF NOT EXISTS doctor_slots (
            slot_id     TEXT PRIMARY KEY,
            doctor_id   TEXT NOT NULL REFERENCES doctors(doctor_id) ON DELETE CASCADE,
            start_at    TIMESTAMPTZ NOT NULL,
            end_at      TIMESTAMPTZ NOT NULL,
            is_booked   BOOLEAN NOT NULL DEFAULT FALSE
        );

        CREATE TABLE IF NOT EXISTS patients (
            patient_id    TEXT PRIMARY KEY,
            full_name     TEXT NOT NULL,
            date_of_birth DATE NOT NULL,
            gender        TEXT CHECK (gender IN ('male', 'female', 'other')),
            phone         TEXT,
            email         TEXT,
            language      TEXT NOT NULL DEFAULT 'ar' CHECK (language IN ('ar', 'en')),
            address       TEXT,
            created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS medical_history (
            id            SERIAL PRIMARY KEY,
            patient_id    TEXT NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
            condition     TEXT NOT NULL,
            diagnosed_on  DATE,
            status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'managed', 'resolved')),
            notes         TEXT
        );

        CREATE TABLE IF NOT EXISTS medications (
            id            SERIAL PRIMARY KEY,
            patient_id    TEXT NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
            name          TEXT NOT NULL,
            dose          TEXT NOT NULL,
            frequency     TEXT NOT NULL,
            since         DATE,
            instructions  TEXT
        );

        CREATE TABLE IF NOT EXISTS visits (
            visit_id          TEXT PRIMARY KEY,
            patient_id        TEXT NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
            doctor_id         TEXT NOT NULL REFERENCES doctors(doctor_id),
            visited_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            reason            TEXT,
            summary_text      TEXT,
            summary_audio_url TEXT,
            approval_status   TEXT NOT NULL DEFAULT 'draft' CHECK (approval_status IN ('draft', 'approved', 'rejected')),
            approved_by       TEXT,
            approved_at       TIMESTAMPTZ
        );
        ALTER TABLE visits ADD COLUMN IF NOT EXISTS chief_complaint TEXT;
        ALTER TABLE visits ADD COLUMN IF NOT EXISTS clinical_notes JSONB;

        CREATE TABLE IF NOT EXISTS daily_briefings (
            briefing_id      TEXT PRIMARY KEY,
            doctor_id        TEXT NOT NULL REFERENCES doctors(doctor_id) ON DELETE CASCADE,
            briefing_date    DATE NOT NULL,
            summary_text     TEXT NOT NULL,
            audio_url        TEXT,
            audio_transcript TEXT,
            agenda_items     JSONB NOT NULL DEFAULT '[]'::jsonb,
            urgent_alerts    JSONB NOT NULL DEFAULT '[]'::jsonb,
            created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            UNIQUE (doctor_id, briefing_date)
        );

        CREATE TABLE IF NOT EXISTS audit_log (
            audit_id        TEXT PRIMARY KEY,
            actor           TEXT NOT NULL,
            action          TEXT NOT NULL,
            workflow_id     TEXT NOT NULL,
            entity_type     TEXT,
            entity_id       TEXT,
            model           TEXT,
            prompt_version  TEXT,
            details         JSONB DEFAULT '{}'::jsonb,
            logged_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS approvals (
            approval_id     TEXT PRIMARY KEY,
            entity_type     TEXT NOT NULL,
            entity_id       TEXT NOT NULL,
            review_status   TEXT NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending', 'approved', 'rejected')),
            reviewer_id     TEXT,
            reason          TEXT,
            edited_fields   JSONB,
            created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            reviewed_at     TIMESTAMPTZ
        );
        DO $$
        BEGIN
            CREATE UNIQUE INDEX IF NOT EXISTS idx_approvals_entity_unique ON approvals (entity_type, entity_id);
        EXCEPTION WHEN unique_violation THEN
            NULL;
        END $$;

        CREATE TABLE IF NOT EXISTS appointments (
            appointment_id TEXT PRIMARY KEY,
            patient_id     TEXT NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
            doctor_id      TEXT NOT NULL REFERENCES doctors(doctor_id) ON DELETE CASCADE,
            slot_id        TEXT REFERENCES doctor_slots(slot_id),
            start_at       TIMESTAMPTZ NOT NULL,
            end_at         TIMESTAMPTZ NOT NULL,
            status         TEXT NOT NULL DEFAULT 'booked' CHECK (status IN ('booked', 'cancelled', 'completed', 'missed')),
            reason_text    TEXT,
            reminder_at    TIMESTAMPTZ,
            created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_appointments_doctor_start ON appointments (doctor_id, start_at);
        CREATE INDEX IF NOT EXISTS idx_appointments_patient_start ON appointments (patient_id, start_at);

        CREATE TABLE IF NOT EXISTS patient_summaries (
            summary_id      TEXT PRIMARY KEY,
            patient_id      TEXT NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
            language        TEXT NOT NULL CHECK (language IN ('ar', 'en')),
            summary         TEXT NOT NULL,
            sections        JSONB NOT NULL DEFAULT '[]'::jsonb,
            model           TEXT NOT NULL,
            prompt_version  TEXT NOT NULL,
            approval_status TEXT NOT NULL DEFAULT 'draft' CHECK (approval_status IN ('draft', 'approved', 'rejected')),
            reviewed_by     TEXT,
            reviewed_at     TIMESTAMPTZ,
            reject_reason   TEXT,
            created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_patient_summaries_lookup ON patient_summaries (patient_id, language, created_at DESC);

        CREATE TABLE IF NOT EXISTS readaloud_jobs (
            job_id          TEXT PRIMARY KEY,
            summary_id      TEXT NOT NULL REFERENCES patient_summaries(summary_id) ON DELETE CASCADE,
            patient_id      TEXT NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
            language        TEXT NOT NULL CHECK (language IN ('ar', 'en')),
            speed           NUMERIC(3,2) NOT NULL DEFAULT 1.00,
            status          TEXT NOT NULL DEFAULT 'done' CHECK (status IN ('queued', 'running', 'done', 'failed')),
            result          JSONB,
            error_code      TEXT,
            created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            UNIQUE (summary_id, language, speed)
        );

        CREATE TABLE IF NOT EXISTS doctor_reviews (
            review_id   TEXT PRIMARY KEY,
            doctor_id   TEXT NOT NULL REFERENCES doctors(doctor_id) ON DELETE CASCADE,
            patient_id  TEXT REFERENCES patients(patient_id) ON DELETE SET NULL,
            rating      INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
            comment     TEXT,
            created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS users (
            user_id            TEXT PRIMARY KEY,
            email              TEXT UNIQUE NOT NULL,
            phone              TEXT,
            password_hash      TEXT NOT NULL,
            full_name          TEXT NOT NULL,
            role               TEXT NOT NULL CHECK (role IN ('patient', 'doctor', 'admin')),
            patient_id         TEXT REFERENCES patients(patient_id) ON DELETE SET NULL,
            doctor_id          TEXT REFERENCES doctors(doctor_id) ON DELETE SET NULL,
            preferred_language TEXT NOT NULL DEFAULT 'ar' CHECK (preferred_language IN ('ar', 'en')),
            avatar_url         TEXT,
            is_active          BOOLEAN NOT NULL DEFAULT TRUE,
            created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            last_login_at      TIMESTAMPTZ
        );

        CREATE TABLE IF NOT EXISTS refresh_tokens (
            token_id    TEXT PRIMARY KEY,
            user_id     TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
            token_hash  TEXT UNIQUE NOT NULL,
            expires_at  TIMESTAMPTZ NOT NULL,
            revoked_at  TIMESTAMPTZ,
            created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user_id ON refresh_tokens(user_id);

        CREATE TABLE IF NOT EXISTS password_reset_tokens (
            reset_id    TEXT PRIMARY KEY,
            user_id     TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
            token_hash  TEXT UNIQUE NOT NULL,
            expires_at  TIMESTAMPTZ NOT NULL,
            used_at     TIMESTAMPTZ,
            created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_user_id ON password_reset_tokens(user_id);

        CREATE TABLE IF NOT EXISTS rules_config (
            rule_id      TEXT PRIMARY KEY,
            rule_name_ar TEXT NOT NULL,
            rule_name_en TEXT NOT NULL,
            parameter    TEXT NOT NULL,
            operator     TEXT NOT NULL CHECK (operator IN ('gt', 'lt', 'gte', 'lte')),
            threshold    NUMERIC(10,2) NOT NULL,
            unit         TEXT NOT NULL,
            priority     TEXT NOT NULL CHECK (priority IN ('elevated', 'urgent')),
            is_active    BOOLEAN NOT NULL DEFAULT TRUE,
            reviewed_by  TEXT,
            reviewed_at  TIMESTAMPTZ
        );

        CREATE TABLE IF NOT EXISTS alerts (
            alert_id    TEXT PRIMARY KEY,
            source      TEXT NOT NULL,
            patient_id  TEXT NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
            doctor_id   TEXT REFERENCES doctors(doctor_id),
            priority    TEXT NOT NULL CHECK (priority IN ('routine', 'elevated', 'urgent')),
            reason_ar   TEXT NOT NULL,
            reason_en   TEXT,
            status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'acknowledged', 'resolved')),
            reviewer_id TEXT,
            created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            resolved_at TIMESTAMPTZ
        );

        CREATE TABLE IF NOT EXISTS observations (
            observation_id TEXT PRIMARY KEY,
            patient_id     TEXT NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
            test_name      TEXT NOT NULL,
            value_num      NUMERIC(10,2),
            value_text     TEXT,
            unit           TEXT NOT NULL,
            ref_min        NUMERIC(10,2),
            ref_max        NUMERIC(10,2),
            flag           TEXT CHECK (flag IN ('normal', 'low', 'high', 'critical')),
            source         TEXT NOT NULL DEFAULT 'manual',
            validated_by   TEXT,
            observed_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS medical_documents (
            document_id     TEXT PRIMARY KEY,
            patient_id      TEXT NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
            file_name       TEXT NOT NULL,
            category        TEXT NOT NULL CHECK (category IN ('laboratory', 'imaging', 'medication', 'clinical-history')),
            mime_type       TEXT NOT NULL,
            file_size_bytes BIGINT NOT NULL DEFAULT 0,
            object_path     TEXT NOT NULL,
            storage_url     TEXT NOT NULL,
            file_url        TEXT NOT NULL,
            status          TEXT NOT NULL DEFAULT 'uploaded'
                            CHECK (status IN ('uploaded', 'processing', 'needs-review', 'validated', 'failed')),
            uploaded_by     TEXT,
            uploaded_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            page_count      INTEGER CHECK (page_count IS NULL OR page_count > 0),
            error_message   TEXT,
            processing_step TEXT NOT NULL DEFAULT 'queued',
            report_date     DATE
        );
        ALTER TABLE medical_documents ADD COLUMN IF NOT EXISTS page_count INTEGER;
        ALTER TABLE medical_documents ADD COLUMN IF NOT EXISTS error_message TEXT;
        ALTER TABLE medical_documents ADD COLUMN IF NOT EXISTS processing_step TEXT NOT NULL DEFAULT 'queued';
        ALTER TABLE medical_documents ADD COLUMN IF NOT EXISTS report_date DATE;
        CREATE INDEX IF NOT EXISTS idx_med_docs_patient ON medical_documents (patient_id, uploaded_at DESC);
        CREATE INDEX IF NOT EXISTS idx_med_docs_status ON medical_documents (status, processing_step);

        CREATE TABLE IF NOT EXISTS medical_document_text (
            text_id         TEXT PRIMARY KEY,
            document_id     TEXT NOT NULL REFERENCES medical_documents(document_id) ON DELETE CASCADE,
            page_number     INTEGER NOT NULL DEFAULT 1,
            extracted_text  TEXT NOT NULL,
            ocr_engine      TEXT,
            confidence      NUMERIC(4,3),
            created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE UNIQUE INDEX IF NOT EXISTS ux_med_doc_text_page ON medical_document_text (document_id, page_number);

        CREATE TABLE IF NOT EXISTS lab_extraction_results (
            result_id          TEXT PRIMARY KEY,
            document_id        TEXT NOT NULL REFERENCES medical_documents(document_id) ON DELETE CASCADE,
            patient_id         TEXT NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
            test_name          TEXT NOT NULL,
            extracted_value    NUMERIC(10,3),
            extracted_text     TEXT,
            unit               TEXT,
            ref_min            NUMERIC(10,3),
            ref_max            NUMERIC(10,3),
            source_excerpt     TEXT NOT NULL,
            source_page        INTEGER NOT NULL DEFAULT 1,
            observed_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            review_status      TEXT NOT NULL DEFAULT 'pending-review'
                               CHECK (review_status IN ('pending-review', 'validated', 'flagged')),
            model              TEXT,
            prompt_version     TEXT,
            created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            canonical_test_key TEXT,
            report_date        DATE,
            value_text         TEXT,
            value_number       DOUBLE PRECISION,
            range_low          DOUBLE PRECISION,
            range_high         DOUBLE PRECISION,
            range_text         TEXT,
            confidence         DOUBLE PRECISION CHECK (confidence IS NULL OR confidence BETWEEN 0 AND 1),
            is_uncertain       BOOLEAN NOT NULL DEFAULT TRUE
        );
        ALTER TABLE lab_extraction_results ADD COLUMN IF NOT EXISTS canonical_test_key TEXT;
        ALTER TABLE lab_extraction_results ADD COLUMN IF NOT EXISTS report_date DATE;
        ALTER TABLE lab_extraction_results ADD COLUMN IF NOT EXISTS value_text TEXT;
        ALTER TABLE lab_extraction_results ADD COLUMN IF NOT EXISTS value_number DOUBLE PRECISION;
        ALTER TABLE lab_extraction_results ADD COLUMN IF NOT EXISTS range_low DOUBLE PRECISION;
        ALTER TABLE lab_extraction_results ADD COLUMN IF NOT EXISTS range_high DOUBLE PRECISION;
        ALTER TABLE lab_extraction_results ADD COLUMN IF NOT EXISTS range_text TEXT;
        ALTER TABLE lab_extraction_results ADD COLUMN IF NOT EXISTS confidence DOUBLE PRECISION;
        ALTER TABLE lab_extraction_results ADD COLUMN IF NOT EXISTS is_uncertain BOOLEAN NOT NULL DEFAULT TRUE;
        CREATE INDEX IF NOT EXISTS idx_lab_ext_doc ON lab_extraction_results (document_id, review_status);
        CREATE INDEX IF NOT EXISTS idx_lab_ext_patient_test_date
            ON lab_extraction_results (patient_id, canonical_test_key, report_date);

        CREATE TABLE IF NOT EXISTS lab_review_state (
            document_id     TEXT PRIMARY KEY REFERENCES medical_documents(document_id) ON DELETE CASCADE,
            patient_id      TEXT NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
            total_items     INTEGER NOT NULL DEFAULT 0,
            validated_items INTEGER NOT NULL DEFAULT 0,
            flagged_items   INTEGER NOT NULL DEFAULT 0,
            state           TEXT NOT NULL DEFAULT 'pending-review'
                            CHECK (state IN ('pending-review', 'in-review', 'completed')),
            updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS lab_review_decisions (
            decision_id     TEXT PRIMARY KEY,
            document_id     TEXT NOT NULL REFERENCES medical_documents(document_id) ON DELETE CASCADE,
            result_id       TEXT NOT NULL REFERENCES lab_extraction_results(result_id) ON DELETE CASCADE,
            patient_id      TEXT NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
            decision        TEXT NOT NULL CHECK (decision IN ('validated', 'flagged')),
            verified_value  NUMERIC(10,3),
            reason          TEXT,
            reviewer_id     TEXT NOT NULL,
            decided_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_lab_dec_patient ON lab_review_decisions (patient_id, decided_at DESC);

        CREATE TABLE IF NOT EXISTS lab_result_review (
            result_id              TEXT PRIMARY KEY REFERENCES lab_extraction_results(result_id) ON DELETE CASCADE,
            status                 TEXT NOT NULL DEFAULT 'pending'
                                   CHECK (status IN ('pending', 'verified', 'corrected', 'flagged')),
            verified_value_number  DOUBLE PRECISION,
            verified_unit          TEXT,
            verified_low           DOUBLE PRECISION,
            verified_high          DOUBLE PRECISION,
            flag_reason            TEXT,
            acknowledged_uncertain BOOLEAN NOT NULL DEFAULT FALSE,
            reviewed_by            TEXT,
            reviewed_at            TIMESTAMPTZ,
            version                INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
            CHECK (status <> 'flagged' OR verified_value_number IS NULL)
        );

        CREATE TABLE IF NOT EXISTS lab_explanation_drafts (
            explanation_id          TEXT PRIMARY KEY,
            patient_id              TEXT NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
            document_id             TEXT NOT NULL REFERENCES medical_documents(document_id) ON DELETE CASCADE,
            language                TEXT NOT NULL CHECK (language IN ('ar', 'en')),
            text                    TEXT NOT NULL,
            sources                 JSONB NOT NULL DEFAULT '[]'::jsonb,
            review_status           TEXT NOT NULL DEFAULT 'pending'
                                    CHECK (review_status IN ('pending', 'approved', 'rejected')),
            reviewed_by             TEXT,
            reviewed_at             TIMESTAMPTZ,
            review_reason           TEXT,
            observation_fingerprint TEXT NOT NULL,
            model                   TEXT,
            prompt_version          TEXT,
            created_by              TEXT NOT NULL,
            created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            CHECK (review_status = 'pending' OR reviewed_by IS NOT NULL),
            CHECK (jsonb_array_length(sources) >= 1)
        );
        CREATE INDEX IF NOT EXISTS idx_lab_explanation_lookup
            ON lab_explanation_drafts (patient_id, document_id, language, created_at DESC);

        CREATE SEQUENCE IF NOT EXISTS kdoc_seq;
        CREATE SEQUENCE IF NOT EXISTS chunk_seq;
        CREATE SEQUENCE IF NOT EXISTS edu_seq;

        CREATE OR REPLACE FUNCTION gen_id(prefix TEXT, seq REGCLASS, width INTEGER DEFAULT 4)
        RETURNS TEXT LANGUAGE sql VOLATILE AS $$
            SELECT prefix || '_' || lpad(nextval(seq)::text, width, '0')
        $$;

        CREATE OR REPLACE FUNCTION set_updated_at()
        RETURNS TRIGGER LANGUAGE plpgsql AS $$
        BEGIN
            NEW.updated_at := NOW();
            RETURN NEW;
        END $$;

        CREATE TABLE IF NOT EXISTS knowledge_documents (
            document_id       TEXT PRIMARY KEY DEFAULT gen_id('kdoc', 'kdoc_seq', 4),
            title             TEXT NOT NULL,
            organization      TEXT,
            year              INTEGER CHECK (year BETWEEN 1900 AND 2100),
            topic             TEXT,
            language          TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('ar', 'en')),
            original_filename TEXT,
            file_url          TEXT NOT NULL,
            file_hash         TEXT,
            status            TEXT NOT NULL DEFAULT 'uploaded'
                              CHECK (status IN ('uploaded', 'extracting', 'chunking', 'embedding', 'stored', 'failed')),
            chunk_count       INTEGER NOT NULL DEFAULT 0,
            error_message     TEXT,
            uploaded_by       TEXT,
            uploaded_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_kdoc_topic ON knowledge_documents (topic, uploaded_at DESC);
        CREATE UNIQUE INDEX IF NOT EXISTS uq_kdoc_file_hash ON knowledge_documents (file_hash)
            WHERE file_hash IS NOT NULL;
        DROP TRIGGER IF EXISTS trg_upd_kdoc ON knowledge_documents;
        CREATE TRIGGER trg_upd_kdoc BEFORE UPDATE ON knowledge_documents
            FOR EACH ROW EXECUTE FUNCTION set_updated_at();

        CREATE TABLE IF NOT EXISTS knowledge_chunks (
            chunk_id        TEXT PRIMARY KEY DEFAULT gen_id('chunk', 'chunk_seq', 6),
            document_id     TEXT NOT NULL REFERENCES knowledge_documents(document_id) ON DELETE CASCADE,
            chunk_index     INTEGER NOT NULL,
            page            INTEGER,
            text            TEXT NOT NULL,
            embedding       vector(1024),
            embedding_model TEXT,
            created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            UNIQUE (document_id, chunk_index)
        );
        CREATE INDEX IF NOT EXISTS idx_chunks_embedding_hnsw
            ON knowledge_chunks USING hnsw (embedding vector_cosine_ops);

        CREATE TABLE IF NOT EXISTS education_content (
            content_id        TEXT PRIMARY KEY DEFAULT gen_id('edu', 'edu_seq', 4),
            topic             TEXT NOT NULL,
            language          TEXT NOT NULL CHECK (language IN ('ar', 'en')),
            translation_group TEXT,
            title             TEXT NOT NULL,
            text              TEXT NOT NULL,
            caption           TEXT,
            image_url         TEXT,
            image_alt_text    TEXT,
            audio_url         TEXT,
            audio_transcript  TEXT NOT NULL,
            key_points        JSONB,
            safety_flags      JSONB NOT NULL DEFAULT '[]'::jsonb,
            review_status     TEXT NOT NULL DEFAULT 'pending'
                              CHECK (review_status IN ('pending', 'approved', 'rejected')),
            reviewed_by       TEXT,
            reviewed_at       TIMESTAMPTZ,
            review_reason     TEXT,
            requested_by      TEXT,
            model             TEXT,
            prompt_version    TEXT,
            created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            CHECK (image_url IS NULL OR (image_alt_text IS NOT NULL AND caption IS NOT NULL)),
            CHECK (review_status = 'pending' OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL))
        );
        CREATE INDEX IF NOT EXISTS idx_edu_status ON education_content (review_status, created_at);
        CREATE INDEX IF NOT EXISTS idx_edu_topic_lang ON education_content (topic, language);
        DROP TRIGGER IF EXISTS trg_upd_edu ON education_content;
        CREATE TRIGGER trg_upd_edu BEFORE UPDATE ON education_content
            FOR EACH ROW EXECUTE FUNCTION set_updated_at();

        CREATE TABLE IF NOT EXISTS education_sources (
            source_id    BIGSERIAL PRIMARY KEY,
            content_id   TEXT NOT NULL REFERENCES education_content(content_id) ON DELETE CASCADE,
            document_id  TEXT NOT NULL REFERENCES knowledge_documents(document_id) ON DELETE RESTRICT,
            chunk_id     TEXT REFERENCES knowledge_chunks(chunk_id) ON DELETE SET NULL,
            page         INTEGER,
            passage_text TEXT NOT NULL,
            position     INTEGER NOT NULL DEFAULT 1
        );
        CREATE INDEX IF NOT EXISTS idx_edusrc_content ON education_sources (content_id, position);
        CREATE INDEX IF NOT EXISTS idx_edusrc_document ON education_sources (document_id);

        CREATE TABLE IF NOT EXISTS ai_analysis (
            analysis_id     TEXT PRIMARY KEY,
            patient_id      TEXT NOT NULL REFERENCES patients(patient_id),
            visit_id        TEXT REFERENCES visits(visit_id),
            doctor_id       TEXT REFERENCES doctors(doctor_id),
            kind            TEXT NOT NULL CHECK (kind IN ('symptom_report', 'clinical_note')),
            language        TEXT NOT NULL CHECK (language IN ('ar', 'en')),
            raw_text        TEXT NOT NULL,
            result          JSONB NOT NULL CHECK (jsonb_typeof(result) = 'object'),
            flagged         BOOLEAN NOT NULL DEFAULT FALSE,
            model           TEXT,
            prompt_version  TEXT,
            review_status   TEXT NOT NULL DEFAULT 'pending'
                            CHECK (review_status IN ('pending', 'approved', 'rejected')),
            reviewed_by     TEXT REFERENCES doctors(doctor_id),
            reviewed_at     TIMESTAMPTZ,
            reject_reason   TEXT,
            created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        """
    )


def downgrade() -> None:
    # Baseline downgrade intentionally omitted to prevent accidental PHI destruction
    pass
