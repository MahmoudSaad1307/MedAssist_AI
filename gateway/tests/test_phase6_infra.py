"""Phase 6 tests: direct signed uploads, stale job sweeper, PHI scrubber, X-Request-ID, vercel.json."""
from __future__ import annotations

import json
import os
import sys
from datetime import datetime, timedelta
from pathlib import Path

from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

import worker  # noqa: E402
from core.auth_utils import create_access_token  # noqa: E402
from core.logging_config import scrub_phi_processor, scrub_phi_value  # noqa: E402
from core.time import CAIRO_TZ  # noqa: E402
from main import app  # noqa: E402
from routes import uploads  # noqa: E402
from services.medical_records import repository as lab_repo  # noqa: E402

client = TestClient(app)


def _patient_headers(patient_id: str = "pat_001") -> dict[str, str]:
    tok = create_access_token({"sub": "usr_p1", "role": "patient", "patient_id": patient_id, "doctor_id": None})
    return {"Authorization": f"Bearer {tok}"}


def test_phi_scrubber_masks_sensitive_keys_and_tokens():
    sample = {
        "user_id": "usr_01",
        "full_name": "Jane Doe",
        "email": "jane@example.com",
        "transcript": "Take Metformin twice daily",
        "nested": {"password": "secret-pw", "note": "contact admin@clinic.com or eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sigval1234"},
    }
    scrubbed = scrub_phi_processor(None, "info", dict(sample))
    assert scrubbed["user_id"] == "usr_01"
    assert scrubbed["full_name"] == "[REDACTED]"
    assert scrubbed["email"] == "[REDACTED]"
    assert scrubbed["transcript"] == "[REDACTED]"
    assert scrubbed["nested"]["password"] == "[REDACTED]"
    assert "admin@clinic.com" not in scrubbed["nested"]["note"]
    assert "eyJhbGciOiJIUzI1NiJ9" not in scrubbed["nested"]["note"]


def test_request_id_header_is_returned():
    resp = client.get("/health", headers={"X-Request-ID": "req_trace_abc"})
    assert resp.status_code == 200
    assert resp.headers.get("X-Request-ID") == "req_trace_abc"


def test_direct_signed_upload_lifecycle(monkeypatch):
    lab_repo.reset_lab_memory_store()
    enqueued: list[tuple[str, str]] = []
    monkeypatch.setattr(
        uploads,
        "enqueue_document_processing",
        lambda doc_id, actor, background_tasks=None: enqueued.append((doc_id, actor)),
    )

    headers = _patient_headers("pat_001")

    # Foreign patient rejected
    forbidden = client.post(
        "/api/uploads/init",
        headers=headers,
        json={"patient_id": "pat_999", "file_name": "lab.pdf", "content_type": "application/pdf", "file_size_bytes": 100},
    )
    assert forbidden.status_code == 403

    # Valid init
    init_resp = client.post(
        "/api/uploads/init",
        headers=headers,
        json={"patient_id": "pat_001", "file_name": "cbc_report.pdf", "content_type": "application/pdf", "file_size_bytes": 16},
    )
    assert init_resp.status_code == 201
    init_data = init_resp.json()
    doc_id = init_data["document_id"]
    obj_path = init_data["object_path"]
    assert lab_repo.get_document(doc_id)["status"] == "uploading"

    # Put valid PDF header directly
    put_resp = client.put(
        f"/api/uploads/direct/{obj_path}",
        headers={**headers, "Content-Type": "application/pdf"},
        content=b"%PDF-1.4\n%%EOF",
    )
    assert put_resp.status_code == 200

    # Complete upload -> enqueues processing
    complete_resp = client.post(
        "/api/uploads/complete",
        headers=headers,
        json={"document_id": doc_id},
    )
    assert complete_resp.status_code == 200
    assert complete_resp.json()["status"] == "processing"
    assert enqueued == [(doc_id, "usr_p1")]

    # Completing twice fails 409
    again = client.post("/api/uploads/complete", headers=headers, json={"document_id": doc_id})
    assert again.status_code == 409


def test_stale_job_sweeper_resets_stuck_processing_docs():
    lab_repo.reset_lab_memory_store()
    stale_time = (datetime.now(CAIRO_TZ) - timedelta(minutes=25)).isoformat()
    fresh_time = (datetime.now(CAIRO_TZ) - timedelta(minutes=2)).isoformat()

    lab_repo.DOC_MEM_STORE["doc_stale"] = {
        "document_id": "doc_stale",
        "patient_id": "pat_001",
        "status": "processing",
        "processing_step": "extracting_values",
        "uploaded_at": stale_time,
    }
    lab_repo.DOC_MEM_STORE["doc_fresh"] = {
        "document_id": "doc_fresh",
        "patient_id": "pat_001",
        "status": "processing",
        "processing_step": "downloading",
        "uploaded_at": fresh_time,
    }

    summary = worker.sweep_stale_jobs(max_age_minutes=15)
    assert summary["medical_documents_reset"] == 1
    assert lab_repo.DOC_MEM_STORE["doc_stale"]["status"] == "failed"
    assert lab_repo.DOC_MEM_STORE["doc_stale"]["error_message"] == "PROCESSING_TIMEOUT"
    assert lab_repo.DOC_MEM_STORE["doc_fresh"]["status"] == "processing"


def test_vercel_config_has_security_headers_and_proxy_rewrites():
    vercel_path = Path(__file__).resolve().parent.parent.parent / "vercel.json"
    cfg = json.loads(vercel_path.read_text(encoding="utf-8"))
    assert len(cfg["rewrites"]) >= 2
    headers_list = cfg["headers"][0]["headers"]
    header_keys = {h["key"] for h in headers_list}
    assert {"Strict-Transport-Security", "X-Content-Type-Options", "X-Frame-Options", "Content-Security-Policy"} <= header_keys
