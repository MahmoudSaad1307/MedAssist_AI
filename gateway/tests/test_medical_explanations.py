"""F6: lab explanation drafts. Grounded in retrieved sources, built from verified values only,
hidden from patients until a doctor approves."""
import os
import sys

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

os.environ["MEDASSIST_STORAGE_MODE"] = "memory"
os.environ["MEDASSIST_AI_MODE"] = "local"
os.environ["MEDASSIST_TTS_MODE"] = "local"
os.environ["MEDASSIST_WEBHOOK_KEY"] = "dev_local_gateway_key_secret_123"

from clients import knowledge_client  # noqa: E402
from core.auth_utils import create_access_token  # noqa: E402
from main import app  # noqa: E402
from repositories.store import StoreRepository, reset_memory_store  # noqa: E402
from services.medical_records import explanation_repository as exp_repo  # noqa: E402
from services.medical_records import explanations as exp_service  # noqa: E402
from services.medical_records import repository as lab_repo  # noqa: E402

KEY = {"X-MedAssist-Key": "dev_local_gateway_key_secret_123"}
client = TestClient(app)

GOOD_TEXT = "Your hemoglobin is 11.2 g/dL, below the reference range of 12 to 16. Your doctor will discuss this."


def headers(role="doctor", sub="doc_003", patient_id=None):
    claims = {"sub": sub, "role": role}
    if role == "doctor":
        claims["doctor_id"] = sub
    if patient_id:
        claims["patient_id"] = patient_id
    return {**KEY, "Authorization": f"Bearer {create_access_token(claims)}"}


def _row(result_id, document_id, patient_id, name, value, unit, report_date, low=12, high=16):
    return {
        "result_id": result_id, "document_id": document_id, "patient_id": patient_id, "test_name": name,
        "canonical_test_key": name.lower().replace(" ", "_"), "report_date": report_date,
        "value_text": str(value), "value_number": float(value), "unit": unit,
        "range_low": low, "range_high": high, "range_text": None, "source_page": 1,
        "source_excerpt": f"{name} {value}", "confidence": 0.9, "is_uncertain": False,
    }


class Recorder:
    """Test double for retrieval and for the model. Records exactly what leaves the gateway."""

    def __init__(self):
        self.queries = []
        self.prompts = []
        self.passages = [
            {
                "chunk_id": "chunk_hb_1",
                "text": "Hemoglobin carries oxygen in the blood.",
                "score": 0.9,
                "source": {
                    "document_id": "who_anemia", "title": "Anaemia guideline", "organization": "WHO",
                    "year": 2011, "page": 0, "topic": "hemoglobin", "url": "not-a-url",
                },
            }
        ]
        self.llm_output = {"text": GOOD_TEXT, "cited_chunk_ids": ["chunk_hb_1"]}

    async def search(self, query, language, top_k):
        self.queries.append(query)
        return {"answerable": bool(self.passages), "results": self.passages}

    async def llm(self, **kwargs):
        self.prompts.append(kwargs["user_prompt"])
        return {"output": self.llm_output, "model": "test-model", "prompt_version": kwargs["prompt_version"],
                "latency_ms": 1}


@pytest.fixture(autouse=True)
def seeded(monkeypatch):
    reset_memory_store()
    lab_repo.reset_lab_memory_store()
    exp_repo.reset_explanation_memory_store()
    monkeypatch.setenv("MEDASSIST_STORAGE_MODE", "memory")
    monkeypatch.delenv("MEDASSIST_KNOWLEDGE_MODE", raising=False)
    lab_repo.DOC_MEM_STORE["docm_a"] = {"document_id": "docm_a", "patient_id": "pat_001", "status": "needs-review"}
    lab_repo._RESULTS_MEM["docm_a"] = [
        _row("lab_h1", "docm_a", "pat_001", "Hemoglobin", 11.2, "g/dL", "2026-09-01"),
        _row("lab_g1", "docm_a", "pat_001", "Glucose", 95, "mg/dL", "2026-09-01", 70, 99),
    ]
    double = Recorder()
    knowledge_client.set_search_override(double.search)
    monkeypatch.setattr(exp_service, "generate_llm_completion", double.llm)
    yield double
    knowledge_client.set_search_override(None)


def verify(result_id="lab_h1", version=1, **extra):
    body = {"patient_id": "pat_001", "result_id": result_id, "expected_version": version, "decision": "verify", **extra}
    res = client.post("/api/labs/docm_a/review", headers=headers(), json=body)
    assert res.status_code == 200, res.text


def generate(language="en", hdrs=None, patient_id="pat_001"):
    return client.post(
        "/api/labs/docm_a/explain",
        headers=hdrs or headers(),
        json={"patient_id": patient_id, "language": language},
    )


def fetch(hdrs=None, patient_id="pat_001", language="en"):
    return client.get(
        "/api/labs/docm_a/explanation",
        params={"patient_id": patient_id, "language": language},
        headers=hdrs or headers(),
    )


def decide(explanation_id, decision="approve", hdrs=None, **extra):
    return client.post(
        f"/api/lab-explanations/{explanation_id}/decision",
        headers=hdrs or headers(),
        json={"decision": decision, **extra},
    )


PATIENT = headers(role="patient", sub="pat_001", patient_id="pat_001")


def test_nothing_is_generated_without_a_verified_result(seeded):
    res = generate()
    assert res.status_code == 409 and res.json()["code"] == "NO_VALIDATED_RESULTS"
    assert seeded.queries == [] and seeded.prompts == []


def test_retrieval_off_mode_blocks_generation_and_empty_kb_fails_closed(seeded, monkeypatch):
    knowledge_client.set_search_override(None)
    verify()

    # Empty knowledge base fails closed (422 NO_SOURCES_FOUND) without generating from model weights
    res_empty = generate()
    assert res_empty.status_code in (422, 503)
    assert seeded.prompts == [] and fetch().json() is None

    # Explicit kill-switch MEDASSIST_KNOWLEDGE_MODE=off returns 503 KNOWLEDGE_UNAVAILABLE
    monkeypatch.setenv("MEDASSIST_KNOWLEDGE_MODE", "off")
    res = generate()
    assert res.status_code == 503 and res.json()["code"] == "KNOWLEDGE_UNAVAILABLE"
    assert seeded.prompts == [] and fetch().json() is None


def test_no_sources_found_fails_closed(seeded):
    verify()
    seeded.passages = []
    res = generate()
    assert res.status_code == 422 and res.json()["code"] == "NO_SOURCES_FOUND"
    assert seeded.prompts == [] and fetch().json() is None


def test_draft_uses_only_verified_values_and_queries_by_test_name_only(seeded):
    verify()  # Hemoglobin verified, Glucose left pending
    res = generate()
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["review_status"] == "pending" and body["reviewed_by"] is None
    assert body["text"] == GOOD_TEXT and body["language"] == "en"
    assert body["sources"] == [
        {"document_id": "who_anemia", "title": "Anaemia guideline", "organization": "WHO",
         "year": 2011, "page": None, "topic": "hemoglobin", "url": None}
    ]
    assert set(body) == {"explanation_id", "patient_id", "document_id", "language", "text", "sources",
                         "review_status", "reviewed_by", "reviewed_at"}
    assert seeded.queries == ["Hemoglobin"]
    assert "Glucose" not in seeded.prompts[0] and "pat_001" not in seeded.prompts[0]


def test_generating_twice_returns_the_same_draft(seeded):
    verify()
    first = generate().json()
    second = generate().json()
    assert first["explanation_id"] == second["explanation_id"]
    assert len(seeded.prompts) == 1


def test_ungrounded_model_output_is_rejected_and_never_stored(seeded):
    verify()
    seeded.llm_output = {"text": GOOD_TEXT, "cited_chunk_ids": ["made_up_chunk"]}
    assert generate().status_code == 502
    seeded.llm_output = {"text": "Your hemoglobin is 9.9 g/dL. Your doctor will discuss this.",
                         "cited_chunk_ids": ["chunk_hb_1"]}
    res = generate()
    assert res.status_code == 502 and res.json()["code"] == "AI_INVALID_OUTPUT"
    assert "9.9" not in res.text
    assert fetch().json() is None


def test_a_patient_sees_nothing_until_a_doctor_approves(seeded):
    verify()
    draft = generate().json()
    blocked = fetch(hdrs=PATIENT)
    assert blocked.status_code == 403 and blocked.json()["code"] == "CONTENT_NOT_APPROVED"
    assert decide(draft["explanation_id"]).status_code == 200
    visible = fetch(hdrs=PATIENT)
    assert visible.status_code == 200 and visible.json()["review_status"] == "approved"
    other = headers(role="patient", sub="pat_002", patient_id="pat_002")
    assert fetch(hdrs=other).status_code == 403


def test_patients_and_service_keys_cannot_generate_or_decide(seeded):
    verify()
    assert generate(hdrs=PATIENT).status_code == 403
    assert generate(hdrs=KEY).status_code == 401  # a bare service key is not authenticated
    draft = generate().json()
    assert decide(draft["explanation_id"], hdrs=PATIENT).status_code == 403
    assert decide(draft["explanation_id"], hdrs=KEY).status_code == 401
    assert fetch(hdrs=KEY).status_code == 401


def test_edit_replaces_the_text_and_approves_in_one_step(seeded):
    verify()
    draft = generate().json()
    res = decide(draft["explanation_id"], "edit", edited_text="Edited by the doctor.")
    assert res.status_code == 200
    body = res.json()["explanation"]
    assert body["review_status"] == "approved" and body["text"] == "Edited by the doctor."
    assert body["reviewed_by"] == "doc_003" and body["reviewed_at"]
    assert exp_repo.list_approval_rows()[0]["entity_type"] == "lab_explanation"
    actions = [row["action"] for row in StoreRepository.list_audit_logs()]
    assert "lab_explanation_drafted" in actions and "lab_explanation_edited" in actions
    assert fetch(hdrs=PATIENT).json()["text"] == "Edited by the doctor."


def test_decision_input_rules(seeded):
    verify()
    draft_id = generate().json()["explanation_id"]
    assert decide(draft_id, "reject").status_code == 400  # reason required
    assert decide(draft_id, "edit").status_code == 400  # text required
    assert decide(draft_id, "approve", edited_text="x").status_code == 400
    assert decide("lexp_missing").status_code == 404


def test_a_rejected_draft_stays_hidden_and_a_decided_draft_cannot_be_decided_again(seeded):
    verify()
    draft_id = generate().json()["explanation_id"]
    rejected = decide(draft_id, "reject", reason="Wording is unclear")
    assert rejected.status_code == 200 and rejected.json()["explanation"]["review_status"] == "rejected"
    assert fetch(hdrs=PATIENT).status_code == 403
    again = decide(draft_id)
    assert again.status_code == 409 and again.json()["code"] == "ALREADY_REVIEWED"
    # A rejected draft can be replaced by a new one.
    assert generate().json()["explanation_id"] != draft_id


def test_an_approved_explanation_is_hidden_when_a_verified_value_changes(seeded):
    verify()
    draft_id = generate().json()["explanation_id"]
    decide(draft_id)
    assert fetch(hdrs=PATIENT).status_code == 200
    correction = {"patient_id": "pat_001", "result_id": "lab_h1", "expected_version": 2, "decision": "correct",
                  "edit": {"value_number": 12.5, "unit": "g/dL", "low": 12, "high": 16}}
    assert client.post("/api/labs/docm_a/review", headers=headers(), json=correction).status_code == 200
    assert fetch(hdrs=PATIENT).status_code == 403


def test_a_stale_pending_draft_cannot_be_approved(seeded):
    verify()
    draft_id = generate().json()["explanation_id"]
    flag = {"patient_id": "pat_001", "result_id": "lab_h1", "expected_version": 2, "decision": "flag",
            "flag_reason": "Wrong unit"}
    assert client.post("/api/labs/docm_a/review", headers=headers(), json=flag).status_code == 200
    res = decide(draft_id)
    assert res.status_code == 409 and res.json()["code"] == "EXPLANATION_STALE"


def test_document_and_patient_must_match(seeded):
    verify()
    assert generate(patient_id="pat_002").status_code == 404
    mismatch = client.post("/api/labs/docm_a/explain", headers=headers(),
                           json={"patient_id": "pat_001", "language": "en", "document_id": "docm_other"})
    assert mismatch.status_code == 400
