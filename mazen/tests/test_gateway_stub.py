"""The local gateway stand-in: contract Part 5 shapes, and the page's calls reaching the right endpoint."""

from gateway_stub import main as stub
from tests.helpers import (
    answer_checkin,
    book,
    doctor_list,
    finish_visit,
    free_slot,
    tomorrow,
)

# ---------- Part 5 services ----------


def test_llm_answer_has_the_contract_shape_and_is_audited(page):
    response = page.post(
        "/api/llm",
        json={
            "workflow_id": "appointments-parse-intent",
            "prompt_version": "intent_v1",
            "system_prompt": "rules",
            "user_prompt": "Today is 2026-11-04 (Wednesday).\nDoctors: none\nText: tomorrow",
            "response_schema": {"type": "object"},
            "temperature": 0.2,
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert set(body) == {"output", "model", "prompt_version", "latency_ms"}
    assert body["output"]["date_from"] == "2026-11-05"
    assert stub.AUDIT_LOG[-1]["workflow_id"] == "appointments-parse-intent"
    assert stub.AUDIT_LOG[-1]["prompt_version"] == "intent_v1"


def test_tts_has_the_contract_shape(page):
    body = page.post("/api/tts", json={"text": "Hello", "language": "en", "voice": None, "speed": 1.0}).json()
    assert set(body) == {"audio_url", "duration_seconds", "characters"}
    assert body["characters"] == 5
    too_long = page.post("/api/tts", json={"text": "x" * 5001, "language": "en"})
    assert too_long.status_code == 400
    assert too_long.json()["code"] == "TEXT_TOO_LONG"


def test_audit_returns_an_id(page):
    record = {"actor": "pat_001", "action": "test", "workflow_id": "w", "entity_type": "e", "entity_id": "1"}
    assert page.post("/api/audit", json=record).json() == {"audit_id": "aud_000001"}


# ---------- The page's calls ----------


def test_page_can_book_reschedule_and_cancel(page, client):
    day = tomorrow()
    slots = page.get("/api/appointments/slots", params={"date_from": day, "date_to": day, "time_of_day": "any"})
    assert slots.status_code == 200
    items = slots.json()["items"]
    first = items[0]
    second = next(slot for slot in items if slot["start"] > first["start"])  # a visit only moves later

    booked = page.post("/api/appointments", json={"patient_id": "pat_001", "slot_id": first["slot_id"], "reason_text": None})
    assert booked.status_code == 201
    appointment_id = booked.json()["appointment_id"]

    moved = page.put(f"/api/appointments/{appointment_id}", json={"patient_id": "pat_001", "new_slot_id": second["slot_id"]})
    assert moved.json()["start"] == second["start"]

    listed = page.get("/api/appointments", params={"patient_id": "pat_001"}).json()
    assert listed["total"] == 1

    cancelled = page.request("DELETE", f"/api/appointments/{appointment_id}", json={"patient_id": "pat_001"})
    assert cancelled.json() == {"appointment_id": appointment_id, "status": "cancelled"}


def test_page_errors_come_back_unchanged(page):
    response = page.post("/api/appointments", json={"patient_id": "pat_001", "slot_id": "slot_nope"})
    assert response.status_code == 404
    assert response.json() == {"error": "Slot not found", "code": "SLOT_NOT_FOUND"}


def test_page_preferences_and_reminders_at_the_contracts_addresses(page, client):
    """The ids in the address (patient, reminder), like Mahmoud's gateway (api-contract.md, gateway table)."""
    saved = page.put("/api/patients/pat_001/preferences", json={"format": "visual", "times": ["08:00"], "language": "en"})
    assert saved.status_code == 200
    assert page.get("/api/patients/pat_001/preferences").json()["format"] == "visual"

    book(client)
    reminders = page.get("/api/reminders", params={"patient_id": "pat_001", "limit": "50"}).json()
    assert reminders["total"] == 1
    reminder_id = reminders["items"][0]["reminder_id"]
    answered = page.post(f"/api/reminders/{reminder_id}/ack", json={"patient_id": "pat_001", "action": "confirm"})
    assert answered.json()["status"] == "acknowledged"


def test_page_followups_and_doctor_list_at_the_contracts_addresses(page, client):
    followup_id = finish_visit(book(client))
    checkin = page.get(f"/api/followups/{followup_id}", params={"patient_id": "pat_001"})
    assert checkin.json()["followup_id"] == followup_id

    reply = page.post(
        f"/api/followups/{followup_id}/reply",
        json={"patient_id": "pat_001", "language": "en",
              "answers": [{"question_id": "q1", "input_method": "choice", "choice": "worse"}]},
    )
    assert reply.status_code == 200

    listed = page.get("/api/doctor/followups", params={"doctor_id": "doc_003", "flagged_only": "true"}).json()
    assert [item["followup_id"] for item in listed["items"]] == [followup_id]


def test_page_can_send_a_contract_post_body_for_intent(page):
    response = page.post(
        "/api/appointments/parse-intent",
        json={"patient_id": "pat_001", "text": "tomorrow evening", "language": "en", "today": "2026-11-04"},
    )
    assert response.json()["intent"]["time_of_day"] == "evening"


# ---------- Approvals (5.4) ----------


def review(page, followup_id, decision, **extra):
    return page.post(
        "/api/approvals",
        json={"entity_type": "followup_summary", "entity_id": followup_id, "decision": decision,
              "reviewer_id": "doc_003", "edited_fields": None, "reason": None, **extra},
    )


def test_approving_a_summary_shows_in_the_doctor_list(page, client):
    followup_id = finish_visit(book(client))
    answer_checkin(client, followup_id)

    response = review(page, followup_id, "approve")
    assert response.status_code == 200
    body = response.json()
    assert set(body) == {"entity_type", "entity_id", "review_status", "reviewed_by", "reviewed_at"}
    assert body["review_status"] == "approved"
    assert doctor_list(client)[0]["approval_status"] == "approved"

    again = review(page, followup_id, "approve")
    assert again.status_code == 409
    assert again.json()["code"] == "ALREADY_REVIEWED"


def test_editing_a_summary_saves_the_doctors_text(page, client):
    followup_id = finish_visit(book(client))
    answer_checkin(client, followup_id)
    response = review(page, followup_id, "edit", edited_fields={"summary": "Patient says pain continues at night."})
    assert response.json()["review_status"] == "approved"
    item = doctor_list(client)[0]
    assert item["ai_summary"] == "Patient says pain continues at night."
    assert item["approval_status"] == "approved"


def test_rejecting_needs_a_reason_and_keeps_the_draft(page, client):
    followup_id = finish_visit(book(client, slot=free_slot(client)))
    answer_checkin(client, followup_id)
    assert review(page, followup_id, "reject").json()["code"] == "INVALID_INPUT"
    response = review(page, followup_id, "reject", reason="Summary misses the night pain")
    assert response.json()["review_status"] == "rejected"
    assert doctor_list(client)[0]["approval_status"] == "draft"


def test_approving_something_unknown_is_entity_not_found(page):
    response = review(page, "fu_9999", "approve")
    assert response.status_code == 404
    assert response.json()["code"] == "ENTITY_NOT_FOUND"


def test_only_a_summary_can_be_reviewed(page, client):
    followup_id = finish_visit(book(client))

    # The patient hasn't answered: there is nothing to review.
    response = review(page, followup_id, "approve")
    assert response.status_code == 400
    assert response.json()["code"] == "INVALID_INPUT"

    # Answered while the AI was down: no summary to approve yet, but the doctor may write one.
    stub.ai_switch["down"] = True
    answer_checkin(client, followup_id)
    stub.ai_switch["down"] = False
    assert review(page, followup_id, "approve").json()["code"] == "INVALID_INPUT"
    assert review(page, followup_id, "reject", reason="Nothing to read").json()["code"] == "INVALID_INPUT"
    assert doctor_list(client)[0]["approval_status"] == "draft"

    written = review(page, followup_id, "edit", edited_fields={"summary": "Patient says the pain continues at night."})
    assert written.json()["review_status"] == "approved"
    assert doctor_list(client)[0]["ai_summary"] == "Patient says the pain continues at night."
