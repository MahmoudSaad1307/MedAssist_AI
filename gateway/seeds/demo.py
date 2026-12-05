"""Synthetic demo & sandbox dataset seeder.

NEVER runs into the 'public' schema when MEDASSIST_ENV=production.
Safe to run against 'sandbox' (including Reset Sandbox from /internal).
"""
from __future__ import annotations

from typing import Literal

from core.auth_utils import hash_password
from core.settings import load_settings
from database import get_db_cursor, reset_active_schema, set_active_schema
from repositories.clinic_store import _INITIAL_CLINIC_STATE
from repositories.store import _INITIAL_STATE


def seed_demo_data(schema: Literal["public", "sandbox"] = "sandbox") -> dict:
    """Populate synthetic clinic, patient, user, and clinical fixtures into target schema."""
    settings = load_settings()
    if schema == "public" and settings.env == "production":
        raise RuntimeError("Refusing to seed demo data into production public schema")

    clinic_state = _INITIAL_CLINIC_STATE()
    patient_state = _INITIAL_STATE()
    demo_pw_hash = hash_password("Clinic@2026")

    token = set_active_schema(schema)
    try:
        with get_db_cursor() as cur:
            for spec in clinic_state["specialties"]:
                cur.execute(
                    """
                    INSERT INTO specialties
                    (specialty_id, slug, name_ar, name_en, description_ar, description_en, icon_name, display_order)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (specialty_id) DO NOTHING
                    """,
                    (
                        spec["specialty_id"],
                        spec["slug"],
                        spec["name_ar"],
                        spec["name_en"],
                        spec["description_ar"],
                        spec["description_en"],
                        spec.get("icon_name", "Stethoscope"),
                        spec.get("display_order", 0),
                    ),
                )

            for br in clinic_state["branches"]:
                cur.execute(
                    """
                    INSERT INTO clinic_branches
                    (branch_id, name_ar, name_en, city_ar, city_en, address_ar, address_en, phone, working_hours_ar, working_hours_en)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (branch_id) DO NOTHING
                    """,
                    (
                        br["branch_id"],
                        br["name_ar"],
                        br["name_en"],
                        br["city_ar"],
                        br["city_en"],
                        br["address_ar"],
                        br["address_en"],
                        br["phone"],
                        br["working_hours_ar"],
                        br["working_hours_en"],
                    ),
                )

            for doc in clinic_state["doctors"].values():
                cur.execute(
                    """
                    INSERT INTO doctors
                    (doctor_id, full_name, full_name_en, specialty, specialty_id, branch_id, title_ar, title_en,
                     bio_ar, bio_en, qualifications_ar, experience_years, consultation_fee, languages,
                     working_days_ar, next_available_slot, rating_avg, rating_count, is_accepting_bookings)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (doctor_id) DO NOTHING
                    """,
                    (
                        doc["doctor_id"],
                        doc["full_name"],
                        doc.get("full_name_en"),
                        doc["specialty"],
                        doc.get("specialty_id"),
                        doc.get("branch_id"),
                        doc.get("title_ar"),
                        doc.get("title_en"),
                        doc.get("bio_ar"),
                        doc.get("bio_en"),
                        doc.get("qualifications_ar"),
                        doc.get("experience_years", 8),
                        doc.get("consultation_fee", 350),
                        doc.get("languages", ["ar", "en"]),
                        doc.get("working_days_ar", "السبت – الأربعاء"),
                        doc.get("next_available_slot"),
                        doc.get("rating_avg", 4.8),
                        doc.get("rating_count", 0),
                        doc.get("is_accepting_bookings", True),
                    ),
                )

            for pat in patient_state["patients"].values():
                cur.execute(
                    """
                    INSERT INTO patients
                    (patient_id, full_name, date_of_birth, gender, phone, email, language, address, created_at, updated_at)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (patient_id) DO NOTHING
                    """,
                    (
                        pat["patient_id"],
                        pat["full_name"],
                        pat["date_of_birth"],
                        pat["gender"],
                        pat.get("phone"),
                        pat.get("email"),
                        pat["language"],
                        pat.get("address"),
                        pat["created_at"],
                        pat["updated_at"],
                    ),
                )

            for pid, items in patient_state["medical_history"].items():
                cur.execute("SELECT COUNT(*) AS cnt FROM medical_history WHERE patient_id = %s", (pid,))
                if int(cur.fetchone()["cnt"]) == 0:
                    for item in items:
                        cur.execute(
                            """
                            INSERT INTO medical_history (patient_id, condition, diagnosed_on, status, notes)
                            VALUES (%s, %s, %s, %s, %s)
                            """,
                            (pid, item["condition"], item.get("diagnosed_on"), item.get("status", "active"), item.get("notes")),
                        )

            for pid, items in patient_state["medications"].items():
                cur.execute("SELECT COUNT(*) AS cnt FROM medications WHERE patient_id = %s", (pid,))
                if int(cur.fetchone()["cnt"]) == 0:
                    for item in items:
                        cur.execute(
                            """
                            INSERT INTO medications (patient_id, name, dose, frequency, since, instructions)
                            VALUES (%s, %s, %s, %s, %s, %s)
                            """,
                            (pid, item["name"], item["dose"], item["frequency"], item.get("since"), item.get("instructions")),
                        )

            for pid, items in patient_state["visits"].items():
                for v in items:
                    cur.execute(
                        """
                        INSERT INTO visits
                        (visit_id, patient_id, doctor_id, visited_at, reason, summary_text, approval_status)
                        VALUES (%s, %s, %s, %s, %s, %s, %s)
                        ON CONFLICT (visit_id) DO NOTHING
                        """,
                        (v["visit_id"], pid, v["doctor_id"], v["visited_at"], v.get("reason"), v.get("summary_text"), v.get("approval_status", "approved")),
                    )

            for u in clinic_state["users"].values():
                cur.execute(
                    """
                    INSERT INTO users
                    (user_id, email, phone, password_hash, full_name, role, patient_id, doctor_id, preferred_language, is_active, created_at)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (user_id) DO NOTHING
                    """,
                    (
                        u["user_id"],
                        u["email"].lower(),
                        u.get("phone"),
                        demo_pw_hash,
                        u["full_name"],
                        u["role"],
                        u.get("patient_id"),
                        u.get("doctor_id"),
                        u.get("preferred_language", "ar"),
                        True,
                        u.get("created_at"),
                    ),
                )

            for rule in clinic_state["rules_config"]:
                cur.execute(
                    """
                    INSERT INTO rules_config
                    (rule_id, rule_name_ar, rule_name_en, parameter, operator, threshold, unit, priority, is_active, reviewed_by)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (rule_id) DO NOTHING
                    """,
                    (
                        rule["rule_id"],
                        rule["rule_name_ar"],
                        rule["rule_name_en"],
                        rule["parameter"],
                        rule["operator"],
                        rule["threshold"],
                        rule["unit"],
                        rule["priority"],
                        rule["is_active"],
                        rule.get("reviewed_by"),
                    ),
                )

            for alt in clinic_state["alerts"]:
                cur.execute(
                    """
                    INSERT INTO alerts
                    (alert_id, source, patient_id, patient_name, doctor_id, priority, reason_ar, reason_en, status, created_at)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (alert_id) DO NOTHING
                    """,
                    (
                        alt["alert_id"],
                        alt["source"],
                        alt["patient_id"],
                        alt.get("patient_name"),
                        alt.get("doctor_id"),
                        alt["priority"],
                        alt["reason_ar"],
                        alt.get("reason_en"),
                        alt.get("status", "open"),
                        alt.get("created_at"),
                    ),
                )

            for item in clinic_state["review_queue"]:
                cur.execute(
                    """
                    INSERT INTO review_queue
                    (item_id, entity_type, entity_id, patient_id, patient_name, title_ar, preview_ar, source_label_ar, review_status, created_at)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    ON CONFLICT (item_id) DO NOTHING
                    """,
                    (
                        item["item_id"],
                        item["entity_type"],
                        item["entity_id"],
                        item["patient_id"],
                        item["patient_name"],
                        item["title_ar"],
                        item["preview_ar"],
                        item["source_label_ar"],
                        item.get("review_status", "pending"),
                        item.get("created_at"),
                    ),
                )

            for pid, obs_list in clinic_state["observations"].items():
                for obs in obs_list:
                    cur.execute(
                        """
                        INSERT INTO observations
                        (observation_id, patient_id, test_name, value_num, unit, ref_min, ref_max, flag, observed_at)
                        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                        ON CONFLICT (observation_id) DO NOTHING
                        """,
                        (
                            obs["observation_id"],
                            pid,
                            obs["test_name"],
                            obs.get("value"),
                            obs["unit"],
                            obs.get("ref_min"),
                            obs.get("ref_max"),
                            obs.get("flag"),
                            obs.get("observed_at"),
                        ),
                    )
    finally:
        reset_active_schema(token)

    return {"schema": schema, "status": "seeded"}


def reset_sandbox_schema() -> dict:
    """Truncate sandbox tables and re-seed fresh synthetic demo data."""
    tables = [
        "education_sources",
        "education_content",
        "knowledge_chunks",
        "knowledge_documents",
        "lab_explanation_drafts",
        "lab_result_review",
        "lab_review_decisions",
        "lab_review_state",
        "lab_extraction_results",
        "medical_document_text",
        "medical_documents",
        "review_queue",
        "observations",
        "alerts",
        "rules_config",
        "password_reset_tokens",
        "refresh_tokens",
        "users",
        "doctor_reviews",
        "readaloud_jobs",
        "patient_summaries",
        "appointments",
        "approvals",
        "daily_briefings",
        "visits",
        "medications",
        "medical_history",
        "patients",
        "doctor_slots",
        "doctor_schedules",
        "doctors",
        "clinic_branches",
        "specialties",
    ]
    token = set_active_schema("sandbox")
    try:
        with get_db_cursor() as cur:
            cur.execute(f"TRUNCATE TABLE {', '.join(tables)} RESTART IDENTITY CASCADE")
    finally:
        reset_active_schema(token)
    return seed_demo_data("sandbox")
