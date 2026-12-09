import os
import sys
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
os.environ["MEDASSIST_STORAGE_MODE"] = "memory"
os.environ["MEDASSIST_AI_MODE"] = "local"
os.environ["MEDASSIST_TTS_MODE"] = "local"

from main import app  # noqa: E402
from repositories.store import reset_memory_store  # noqa: E402

client = TestClient(app)


def test_public_doctors_specialties_branches_and_search():
    reset_memory_store()
    specs = client.get("/api/specialties")
    assert specs.status_code == 200
    assert len(specs.json()["specialties"]) >= 5

    branches = client.get("/api/branches")
    assert branches.status_code == 200
    assert len(branches.json()["branches"]) >= 3

    docs = client.get("/api/doctors")
    assert docs.status_code == 200
    assert len(docs.json()["doctors"]) >= 5

    search = client.get("/api/search?q=طارق")
    assert search.status_code == 200
    assert len(search.json()["doctors"]) >= 1
    assert search.json()["patients"] == []  # guest cannot see patients


def test_auth_register_login_profile_and_rbac():
    reset_memory_store()
    # Register new patient
    reg = client.post(
        "/api/auth/register",
        json={
            "full_name": "سلمى عبد الله",
            "email": "salma@example.com",
            "password": "Password123!",
            "phone": "+201001234999",
            "date_of_birth": "1995-04-12",
            "gender": "female",
        },
    )
    assert reg.status_code == 201
    data = reg.json()
    assert data["user"]["role"] == "patient"
    assert data["user"]["patient_id"].startswith("pat_")
    pat_token = data["access_token"]

    # Patient can access /me
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {pat_token}"})
    assert me.status_code == 200
    assert me.json()["user"]["email"] == "salma@example.com"

    # Patient CANNOT access doctor review queue -> 403 FORBIDDEN
    forbidden = client.get("/api/review-queue", headers={"Authorization": f"Bearer {pat_token}"})
    assert forbidden.status_code == 403
    assert forbidden.json()["code"] == "FORBIDDEN"

    # Doctor login works and can access review queue
    doc_login = client.post(
        "/api/auth/login",
        json={"email": "dr.tarek@clinic.medassist.local", "password": "Clinic@2026"},
    )
    assert doc_login.status_code == 200
    doc_token = doc_login.json()["access_token"]
    rq = client.get("/api/review-queue", headers={"Authorization": f"Bearer {doc_token}"})
    assert rq.status_code == 200
    assert len(rq.json()["items"]) >= 1


def test_safety_rules_and_timeline_privacy():
    reset_memory_store()
    doc_login = client.post(
        "/api/auth/login",
        json={"email": "dr.tarek@clinic.medassist.local", "password": "Clinic@2026"},
    )
    doc_token = doc_login.json()["access_token"]

    pat_login = client.post(
        "/api/auth/login",
        json={"email": "patient1@clinic.medassist.local", "password": "Clinic@2026"},
    )
    pat_token = pat_login.json()["access_token"]

    # Safety check with urgent SpO2
    safety = client.post(
        "/api/safety/check",
        headers={"Authorization": f"Bearer {pat_token}"},
        json={"patient_id": "pat_001", "text": "ألم شديد بالصدر", "vitals": {"spo2": 88}},
    )
    assert safety.status_code == 200
    assert safety.json()["priority"] == "urgent"

    # Patient can read their own timeline (excluding internal alert events)
    pat_tl = client.get("/api/patients/pat_001/timeline", headers={"Authorization": f"Bearer {pat_token}"})
    assert pat_tl.status_code == 200
    assert all(e["type"] != "alert" for e in pat_tl.json()["events"])

    # Patient CANNOT read another patient's timeline -> 403 FORBIDDEN
    other_tl = client.get("/api/patients/pat_003/timeline", headers={"Authorization": f"Bearer {pat_token}"})
    assert other_tl.status_code == 403

    # Doctor timeline includes alert events
    doc_tl = client.get("/api/patients/pat_003/timeline", headers={"Authorization": f"Bearer {doc_token}"})
    assert doc_tl.status_code == 200
    assert any(e["type"] == "alert" for e in doc_tl.json()["events"])


def test_document_upload_serve_and_jwt_reviewer_identity():
    reset_memory_store()
    doc_login = client.post(
        "/api/auth/login",
        json={"email": "dr.tarek@clinic.medassist.local", "password": "Clinic@2026"},
    )
    doc_token = doc_login.json()["access_token"]
    doc_headers = {"Authorization": f"Bearer {doc_token}"}

    # 1. Upload PDF document (F1) and download via /api/files/{document_id}
    up = client.post(
        "/api/documents/upload",
        headers=doc_headers,
        data={"patient_id": "pat_001", "category": "laboratory", "title": "HbA1c Lab.pdf"},
        files={"file": ("lab.pdf", b"%PDF-1.4 fake-pdf-bytes", "application/pdf")},
    )
    assert up.status_code == 201
    doc_id = up.json()["document_id"]
    assert up.json()["mime_type"] == "application/pdf"

    served = client.get(f"/api/files/{doc_id}", headers=doc_headers)
    assert served.status_code == 200
    assert served.headers["content-type"] == "application/pdf"
    assert served.content == b"%PDF-1.4 fake-pdf-bytes"

    # 2. Approvals endpoint derives reviewer_id from JWT, ignoring spoofed body reviewer_id
    sum_res = client.post("/api/patients/pat_003/summary", headers=doc_headers, json={"language": "ar"})
    assert sum_res.status_code == 201
    summary_id = sum_res.json()["summary_id"]

    app_res = client.post(
        "/api/approvals",
        headers=doc_headers,
        json={
            "entity_type": "patient_summary",
            "entity_id": summary_id,
            "decision": "approve",
            "reviewer_id": "spoofed_doctor_999",
        },
    )
    assert app_res.status_code == 200
    assert app_res.json()["reviewed_by"] == "doc_003"

    # 3. Lab review (F5) derives reviewer_id from the JWT session. A body-supplied reviewer_id is
    #    not accepted at all (extra fields are rejected), so it cannot be spoofed.
    from services.medical_records import repository as lab_repo

    lab_repo._RESULTS_MEM[doc_id] = [{
        "result_id": "res_1", "document_id": doc_id, "patient_id": "pat_001", "test_name": "HbA1c",
        "canonical_test_key": "hba1c", "report_date": "2026-11-06", "value_text": "6.4",
        "value_number": 6.4, "unit": "%", "range_low": 4.0, "range_high": 5.6, "range_text": None,
        "source_page": 1, "source_excerpt": "HbA1c 6.4 %", "confidence": 0.9, "is_uncertain": False,
    }]
    review_body = {"patient_id": "pat_001", "result_id": "res_1", "expected_version": 1, "decision": "verify"}
    spoofed = client.post(
        f"/api/labs/{doc_id}/review", headers=doc_headers, json={**review_body, "reviewer_id": "spoofed_doctor_999"}
    )
    assert spoofed.status_code == 400
    rev = client.post(f"/api/labs/{doc_id}/review", headers=doc_headers, json=review_body)
    assert rev.status_code == 200
    assert rev.json()["review"]["status"] == "verified"
    assert rev.json()["review"]["reviewed_by"] == "doc_003"

    # 4. Audio upload works and returns audio_url
    aud = client.post(
        "/api/audio/upload",
        headers=doc_headers,
        data={"patient_id": "pat_001"},
        files={"file": ("voice.wav", b"RIFF0000WAVEfmt ", "audio/wav")},
    )
    assert aud.status_code == 201
    assert aud.json()["content_type"] == "audio/wav"
