"""Access rules for documents, files, extractions, trends and observations (synthetic data only).

The web proxy adds the shared service key to every request, including logged-out ones, so the key alone
must never open patient data. Patients may only reach their own records.
"""
import os
import sys

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

os.environ["MEDASSIST_STORAGE_MODE"] = "memory"
os.environ["MEDASSIST_AI_MODE"] = "local"
os.environ["MEDASSIST_TTS_MODE"] = "local"
os.environ["MEDASSIST_WEBHOOK_KEY"] = "dev_local_gateway_key_secret_123"

from core.auth_utils import create_access_token  # noqa: E402
from main import app  # noqa: E402
from repositories.store import reset_memory_store  # noqa: E402
from services.medical_records import repository as lab_repo  # noqa: E402

KEY = {"X-MedAssist-Key": "dev_local_gateway_key_secret_123"}
FAKE_PDF = b"%PDF-1.4 fake-pdf-bytes"
client = TestClient(app)


def as_user(role, sub, patient_id=None):
    claims = {"sub": sub, "role": role}
    if role == "doctor":
        claims["doctor_id"] = sub
    if patient_id:
        claims["patient_id"] = patient_id
    return {**KEY, "Authorization": f"Bearer {create_access_token(claims)}"}


DOCTOR = as_user("doctor", "doc_003")
PATIENT_1 = as_user("patient", "pat_001", "pat_001")
PATIENT_2 = as_user("patient", "pat_002", "pat_002")


@pytest.fixture(autouse=True)
def clean(monkeypatch):
    reset_memory_store()
    lab_repo.reset_lab_memory_store()
    monkeypatch.setenv("MEDASSIST_STORAGE_MODE", "memory")


def upload(headers, patient_id):
    return client.post(
        "/api/documents/upload",
        headers=headers,
        files={"file": ("lab.pdf", FAKE_PDF, "application/pdf")},
        data={"patient_id": patient_id, "category": "laboratory"},
    )


@pytest.fixture
def docs():
    first = upload(DOCTOR, "pat_001")
    second = upload(DOCTOR, "pat_002")
    assert first.status_code == 201 and second.status_code == 201
    return first.json()["document_id"], second.json()["document_id"]


def test_the_service_key_alone_is_refused_on_every_patient_data_route(docs):
    doc_1, _ = docs
    calls = [
        client.get("/api/documents", headers=KEY),
        client.get(f"/api/documents/{doc_1}", headers=KEY),
        client.get(f"/api/files/{doc_1}", headers=KEY),
        client.get(f"/api/documents/{doc_1}/extractions", headers=KEY),
        client.post(f"/api/documents/{doc_1}/analyze", headers=KEY),
        client.get("/api/patients/pat_001/lab-observations", headers=KEY),
        client.get("/api/patients/pat_001/lab-trends", params={"test": "hemoglobin"}, headers=KEY),
        client.post(
            "/api/documents/upload",
            headers=KEY,
            files={"file": ("lab.pdf", FAKE_PDF, "application/pdf")},
            data={"patient_id": "pat_001", "category": "laboratory"},
        ),
    ]
    for response in calls:
        assert response.status_code in (401, 403), response.request.url
    assert all(response.status_code != 200 for response in calls)


def test_a_logged_out_request_without_any_credential_is_refused(docs):
    assert client.get("/api/documents").status_code == 401


def test_a_patient_lists_only_their_own_documents_whatever_filter_they_send(docs):
    doc_1, doc_2 = docs
    own = client.get("/api/documents", headers=PATIENT_1).json()["items"]
    assert [d["document_id"] for d in own] == [doc_1]
    sneaky = client.get("/api/documents", params={"patient_id": "pat_002"}, headers=PATIENT_1)
    assert sneaky.status_code == 403
    both = client.get("/api/documents", headers=DOCTOR).json()["items"]
    assert {d["document_id"] for d in both} == {doc_1, doc_2}


def test_a_patient_cannot_read_or_download_another_patients_document(docs):
    doc_1, doc_2 = docs
    assert client.get(f"/api/documents/{doc_1}", headers=PATIENT_1).status_code == 200
    foreign = client.get(f"/api/documents/{doc_2}", headers=PATIENT_1)
    assert foreign.status_code == 404 and foreign.json()["code"] == "DOCUMENT_NOT_FOUND"
    assert client.get(f"/api/files/{doc_1}", headers=PATIENT_1).status_code == 200
    stolen = client.get(f"/api/files/{doc_2}", headers=PATIENT_1)
    assert stolen.status_code == 404 and stolen.content != FAKE_PDF
    # Same answer as a document that does not exist, so ids cannot be probed.
    missing = client.get("/api/files/docm_missing", headers=PATIENT_1)
    assert stolen.json()["code"] == missing.json()["code"]


def test_raw_storage_paths_are_scoped_to_the_signed_in_patient(docs):
    doc_1, doc_2 = docs
    own_path = lab_repo.DOC_MEM_STORE[doc_1]["object_path"]
    foreign_path = lab_repo.DOC_MEM_STORE[doc_2]["object_path"]
    assert client.get(f"/api/files/raw/{foreign_path}", headers=PATIENT_1).status_code == 404
    assert client.get(f"/api/files/raw/{own_path}", headers=PATIENT_1).status_code == 200
    assert client.get(f"/api/files/raw/{foreign_path}", headers=KEY).status_code in (401, 403)


def test_a_patient_cannot_upload_to_someone_elses_record(docs):
    assert upload(PATIENT_1, "pat_002").status_code == 403
    assert upload(PATIENT_1, "pat_001").status_code == 201


def test_patients_cannot_reach_extractions_or_retry(docs):
    doc_1, _ = docs
    assert client.get(f"/api/documents/{doc_1}/extractions", headers=PATIENT_1).status_code == 403
    assert client.post(f"/api/documents/{doc_1}/analyze", headers=PATIENT_1).status_code == 403


def test_storage_details_never_leave_the_gateway(docs):
    doc_1, _ = docs
    uploaded = upload(DOCTOR, "pat_001").json()
    responses = [
        uploaded,
        client.get(f"/api/documents/{doc_1}", headers=DOCTOR).json(),
        client.get("/api/documents", headers=DOCTOR).json()["items"][0],
    ]
    for body in responses:
        assert "storage_url" not in body and "object_path" not in body
        assert body["file_url"].endswith(f"/api/files/{body['document_id']}")


def test_the_document_list_uses_the_contract_shape(docs):
    body = client.get("/api/documents", headers=DOCTOR).json()
    assert set(body) == {"items", "total"} and body["total"] == len(body["items"]) == 2


def test_an_unknown_document_is_document_not_found_for_get_and_files(docs):
    res = client.get("/api/documents/docm_missing", headers=DOCTOR)
    assert res.status_code == 404 and res.json()["code"] == "DOCUMENT_NOT_FOUND"


def test_an_oversized_multipart_upload_is_refused(monkeypatch):
    from routes import documents as documents_routes

    monkeypatch.setattr(documents_routes, "MAX_UPLOAD_BYTES", 10)
    res = upload(DOCTOR, "pat_001")  # FAKE_PDF is longer than 10 bytes
    assert res.status_code == 400 and res.json()["code"] == "INVALID_INPUT"
    assert lab_repo.DOC_MEM_STORE == {}


def init_upload(headers, patient_id="pat_001"):
    res = client.post(
        "/api/uploads/init",
        headers=headers,
        json={
            "patient_id": patient_id,
            "file_name": "a.pdf",
            "content_type": "application/pdf",
            "file_size_bytes": len(FAKE_PDF),
            "category": "laboratory",
        },
    )
    assert res.status_code == 201, res.text
    body = res.json()
    return body["document_id"], f"/api/uploads/direct/{body['object_path']}"


PDF_HEADERS = {"Content-Type": "application/pdf"}


def test_an_oversized_direct_put_is_refused_by_declared_length_and_while_streaming(monkeypatch):
    from routes import uploads as uploads_routes

    _, path = init_upload(DOCTOR)
    monkeypatch.setattr(uploads_routes, "MAX_UPLOAD_BYTES", 10)
    declared = client.put(path, headers={**DOCTOR, **PDF_HEADERS}, content=FAKE_PDF)
    assert declared.status_code == 400 and declared.json()["code"] == "INVALID_INPUT"

    def body():
        # No Content-Length: the limit must still hold while the body is read.
        yield FAKE_PDF[:8]
        yield FAKE_PDF[8:]

    streamed = client.put(path, headers={**DOCTOR, **PDF_HEADERS}, content=body())
    assert streamed.status_code == 400 and streamed.json()["code"] == "INVALID_INPUT"


def test_a_direct_put_to_the_issued_path_by_the_same_user_works():
    _, path = init_upload(PATIENT_1)
    res = client.put(path, headers={**PATIENT_1, **PDF_HEADERS}, content=FAKE_PDF)
    assert res.status_code == 200 and res.json()["status"] == "uploaded"


def test_a_direct_put_to_a_path_that_was_never_issued_is_refused():
    path = "/api/uploads/direct/documents/pat_001/docm_made_up/a.pdf"
    res = client.put(path, headers={**DOCTOR, **PDF_HEADERS}, content=FAKE_PDF)
    assert res.status_code == 404 and res.json()["code"] == "DOCUMENT_NOT_FOUND"


def test_a_direct_put_cannot_target_another_users_upload():
    _, path = init_upload(PATIENT_1)
    other_patient = client.put(path, headers={**PATIENT_2, **PDF_HEADERS}, content=FAKE_PDF)
    other_doctor = client.put(path, headers={**as_user("doctor", "doc_004"), **PDF_HEADERS}, content=FAKE_PDF)
    for res in (other_patient, other_doctor):
        assert res.status_code == 404 and res.json()["code"] == "DOCUMENT_NOT_FOUND"


def test_a_finalized_file_cannot_be_overwritten_through_the_direct_put():
    doc_id, path = init_upload(DOCTOR)
    lab_repo.update_document(doc_id, status="uploaded")
    res = client.put(path, headers={**DOCTOR, **PDF_HEADERS}, content=b"%PDF-1.4 replaced")
    assert res.status_code == 404


def test_the_service_key_alone_cannot_use_the_direct_put():
    _, path = init_upload(DOCTOR)
    res = client.put(path, headers={**KEY, **PDF_HEADERS}, content=FAKE_PDF)
    assert res.status_code in (401, 403)
