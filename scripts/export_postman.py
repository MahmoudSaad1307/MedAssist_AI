"""Create the shared Postman collection for the knowledge module.

    python scripts/export_postman.py            # writes postman/*.json

Built from the endpoint registry, so it always matches the code. Import both files into Postman,
pick the "MedAssist Local" environment, set api_key (the MEDASSIST_API_KEY of your .env) and run the
folder "End-to-end flow" with the Collection Runner. Every request has tests (status code, shape,
error code).
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import _bootstrap  # noqa: F401

from app.api.registry import ENDPOINTS, SERVICES, Endpoint

ROOT = _bootstrap.ROOT
OUT = ROOT / "postman"
FILTERS = {"organization": None, "topic": None, "year_from": None}


def example(ep: Endpoint) -> dict:
    return json.loads(json.dumps(ep.model.model_config["json_schema_extra"]["examples"][0]))


def script(*lines: str) -> dict:
    return {"listen": "test", "script": {"type": "text/javascript", "exec": list(lines)}}


def req(name: str, method: str, path: str, body=None, tests: list[str] | None = None, auth: bool = True,
        formdata: list | None = None, description: str = "") -> dict:
    headers = [{"key": "X-MedAssist-Key", "value": "{{api_key}}"}] if auth else []
    r: dict = {"method": method, "header": headers, "description": description,
               "url": {"raw": "{{base_url}}" + path, "host": ["{{base_url}}"], "path": [p for p in path.split("/") if p]}}
    if "?" in path:
        base, q = path.split("?", 1)
        r["url"]["path"] = [p for p in base.split("/") if p]
        r["url"]["query"] = [{"key": kv.split("=")[0], "value": kv.split("=", 1)[1]} for kv in q.split("&")]
    if body is not None:
        r["header"].append({"key": "Content-Type", "value": "application/json"})
        r["body"] = {"mode": "raw", "raw": json.dumps(body, ensure_ascii=False, indent=2),
                     "options": {"raw": {"language": "json"}}}
    if formdata:
        r["body"] = {"mode": "formdata", "formdata": formdata}
    item = {"name": name, "request": r}
    if tests:
        item["event"] = [script(*tests)]
    return item


def status_test(code: int, *extra: str) -> list[str]:
    return [f'pm.test("status is {code}", () => pm.response.to.have.status({code}));', *extra]


def error_test(code: int, err: str) -> list[str]:
    return [f'pm.test("status is {code}", () => pm.response.to.have.status({code}));',
            f'pm.test("error code {err}", () => pm.expect(pm.response.json().code).to.eql("{err}"));']


def build() -> dict:
    by = {e.key: e for e in ENDPOINTS + SERVICES}
    contract_items = []
    for key in ("N1", "N2", "N3", "N4", "N5", "N6", "N7", "N8", "N9", "N10", "X1", "X2"):
        ep = by[key]
        contract_items.append(req(f"{key} {ep.summary}", "POST", f"/webhook/{ep.webhook_path}", example(ep),
                                  status_test(ep.status) if key not in ("N5", "N6", "N8", "N4", "N2", "X2") else
                                  [f'pm.test("responds (2xx or a documented error)", () => pm.expect(pm.response.code).to.be.oneOf([{ep.status}, 400, 404, 409]));']))
    service_items = []
    for key in ("S1", "S2", "S3", "S4", "S5", "S6"):
        ep = by[key]
        service_items.append(req(f"{key} {ep.summary}", "POST", f"/api/{ep.webhook_path}", example(ep),
                                 [f'pm.test("responds (2xx or a documented error)", () => pm.expect(pm.response.code).to.be.oneOf([{ep.status}, 400, 404, 409, 503]));']))

    flow = [
        req("1. Upload a file", "POST", "/api/files/upload", tests=status_test(
            201, 'pm.collectionVariables.set("file_url", pm.response.json().file_url);'),
            formdata=[{"key": "file", "type": "file", "src": "sample_data/synthetic_hba1c_guide_en.txt"}],
            description="Choose any PDF/DOCX/TXT in the file field before running."),
        req("2. N2 start processing (duplicates are accepted once, then refused)", "POST", "/webhook/knowledge-documents-create",
            {"file_url": "{{file_url}}", "original_filename": "synthetic_hba1c_guide_en.txt",
             "title": "Synthetic HbA1c patient guide", "organization": "MedAssist Demo", "year": 2026,
             "topic": "diabetes", "language": "en", "uploaded_by": "user_001"},
            ['const b = pm.response.json();',
             'pm.test("202 accepted, or 409 DUPLICATE_DOCUMENT on a re-run", () => pm.expect(pm.response.code).to.be.oneOf([202, 409]));',
             'if (pm.response.code === 202) { pm.collectionVariables.set("document_id", b.document_id); }',
             'if (pm.response.code === 409) { pm.expect(b.code).to.eql("DUPLICATE_DOCUMENT"); '
             'const m = (b.details[0] || "").match(/kdoc_\\d+/); if (m) pm.collectionVariables.set("document_id", m[0]); }']),
        req("3. N2 again with the same file is refused (409)", "POST", "/webhook/knowledge-documents-create",
            {"file_url": "{{file_url}}", "original_filename": "synthetic_hba1c_guide_en.txt", "title": "Same file again",
             "language": "en"}, error_test(409, "DUPLICATE_DOCUMENT")),
        req("4. N4 status (run until status is stored)", "POST", "/webhook/knowledge-documents-get",
            {"document_id": "{{document_id}}"},
            status_test(200, 'pm.test("has a status", () => pm.expect(pm.response.json().status).to.be.oneOf('
                             '["uploaded","extracting","chunking","embedding","stored","failed"]));')),
        req("5. N1 search", "POST", "/webhook/knowledge-search",
            {"query": "What does a high HbA1c mean?", "language": "en", "filters": FILTERS, "top_k": 5},
            status_test(200, 'const b = pm.response.json();',
                        'pm.test("answerable with sources", () => { pm.expect(b.answerable).to.eql(true); '
                        'pm.expect(b.results[0].source.title).to.be.a("string"); pm.expect(b.results[0].score).to.be.within(0, 1); });')),
        req("6. N1 search declines an unrelated question", "POST", "/webhook/knowledge-search",
            {"query": "Best pizza restaurant in Cairo", "language": "en", "filters": FILTERS},
            status_test(200, 'pm.test("declined", () => pm.expect(pm.response.json().answerable).to.eql(false));')),
        req("7. X1 grounded answer", "POST", "/webhook/knowledge-answer",
            {"query": "What does a high HbA1c mean?", "language": "en", "filters": FILTERS},
            status_test(200, 'pm.test("answer cites sources", () => { const b = pm.response.json(); '
                             'pm.expect(b.answerable).to.eql(true); pm.expect(b.citations.length).to.be.above(0); });')),
        req("8. N9 generate education content (English + Arabic, with image and audio)", "POST", "/webhook/education-generate",
            {"topic": "hba1c", "languages": ["en", "ar"], "requested_by": "user_001"},
            status_test(201, 'const items = pm.response.json().items;',
                        'pm.test("two pending items", () => { pm.expect(items.length).to.eql(2); '
                        'items.forEach(i => pm.expect(i.review_status).to.eql("pending")); });',
                        'pm.test("every item has an image", () => items.forEach(i => pm.expect(i.image_url).to.be.a("string")));',
                        'pm.collectionVariables.set("content_id", items[0].content_id);')),
        req("9. N8 patient cannot read pending content (403)", "POST", "/webhook/education-get",
            {"content_id": "{{content_id}}", "audience": "patient"}, error_test(403, "CONTENT_NOT_APPROVED")),
        req("10. N10 doctor review queue (source passages + safety flags)", "POST", "/webhook/education-pending-list",
            {"language": None, "limit": 50},
            status_test(200, 'pm.test("items carry source passages and flags", () => { const i = pm.response.json().items[0]; '
                             'pm.expect(i.source_passages.length).to.be.above(0); pm.expect(i.safety_flags).to.be.an("array"); });')),
        req("11. S4 doctor approves", "POST", "/api/approvals",
            {"entity_type": "education_content", "entity_id": "{{content_id}}", "decision": "approve",
             "reviewer_id": "doc_003", "edited_fields": None, "reason": None},
            status_test(200, 'pm.test("approved", () => pm.expect(pm.response.json().review_status).to.eql("approved"));')),
        req("12. N8 patient reads approved content (image, audio, sources)", "POST", "/webhook/education-get",
            {"content_id": "{{content_id}}", "audience": "patient"},
            status_test(200, 'const b = pm.response.json();',
                        'pm.test("multimedia + sources", () => { pm.expect(b.image.url).to.be.a("string"); '
                        'pm.expect(b.image.alt_text).to.be.a("string"); pm.expect(b.audio.transcript).to.be.a("string"); '
                        'pm.expect(b.sources.length).to.be.above(0); });')),
        req("13. X2 create image and audio again", "POST", "/webhook/education-media", {"content_id": "{{content_id}}"},
            status_test(200, 'pm.test("image present", () => pm.expect(pm.response.json().image_url).to.be.a("string"));')),
        req("14. Metrics: response time, tokens, estimated cost", "GET", "/api/metrics",
            tests=status_test(200, 'pm.test("has workflows", () => pm.expect(pm.response.json().workflows).to.be.an("object"));')),
    ]

    negative = [
        req("Missing key gives 401", "POST", "/webhook/knowledge-search", example(by["N1"]), error_test(401, "UNAUTHORIZED"), auth=False),
        req("N1 unsupported language gives 400", "POST", "/webhook/knowledge-search",
            {**example(by["N1"]), "language": "fr"}, error_test(400, "UNSUPPORTED_LANGUAGE")),
        req("N1 top_k above 10 gives 400", "POST", "/webhook/knowledge-search",
            {**example(by["N1"]), "top_k": 11}, error_test(400, "INVALID_INPUT")),
        req("N2 unsupported file type gives 400", "POST", "/webhook/knowledge-documents-create",
            {"file_url": "http://127.0.0.1:8000/files/x.exe", "original_filename": "x.exe", "title": "t", "language": "en"},
            error_test(400, "UNSUPPORTED_FILE_TYPE")),
        req("N2 missing file gives 404", "POST", "/webhook/knowledge-documents-create",
            {"file_url": "http://127.0.0.1:8000/files/uploads/nope.pdf", "original_filename": "nope.pdf", "title": "t", "language": "en"},
            error_test(404, "FILE_NOT_FOUND")),
        req("N4 unknown document gives 404", "POST", "/webhook/knowledge-documents-get", {"document_id": "kdoc_9999"},
            error_test(404, "DOCUMENT_NOT_FOUND")),
        req("N9 unsupported language gives 400", "POST", "/webhook/education-generate", {"topic": "hba1c", "languages": ["fr"]},
            error_test(400, "UNSUPPORTED_LANGUAGE")),
        req("N9 topic without sources gives 422", "POST", "/webhook/education-generate", {"topic": "zzqx unrelated words", "languages": ["en"]},
            error_test(422, "NO_SOURCES_FOUND")),
        req("N8 unknown content gives 404", "POST", "/webhook/education-get", {"content_id": "edu_9999", "audience": "doctor"},
            error_test(404, "CONTENT_NOT_FOUND")),
        req("S4 unknown reviewer gives 400", "POST", "/api/approvals",
            {"entity_type": "education_content", "entity_id": "edu_0002", "decision": "approve", "reviewer_id": "doc_999"},
            error_test(400, "INVALID_INPUT")),
    ]
    page = [req(f"{k} {by[k].summary}", "POST", p, example(by[k]),
                [f'pm.test("responds", () => pm.expect(pm.response.code).to.be.oneOf([{by[k].status}, 400, 404, 409]));'])
            for k, p in (("N1", "/api/knowledge/search"), ("X1", "/api/knowledge/answer"), ("N9", "/api/education/generate"))]
    page += [req("N3 list documents", "GET", "/api/knowledge/documents?status=stored&limit=50", tests=status_test(200)),
             req("N7 list education (patient)", "GET", "/api/education?audience=patient&language=en", tests=status_test(200)),
             req("N10 pending list", "GET", "/api/education/pending?limit=50", tests=status_test(200)),
             req("Health (no key)", "GET", "/health", tests=status_test(200), auth=False)]

    return {
        "info": {"name": "MedAssist AI - Medical knowledge (Nourhan)",
                 "description": "N1-N10, X1-X2 and shared services S1-S6. Set api_key in the environment. "
                                "Run 'End-to-end flow' with the Collection Runner. Generated from app/api/registry.py.",
                 "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"},
        "item": [{"name": "End-to-end flow", "item": flow},
                 {"name": "Contract webhooks (examples)", "item": contract_items},
                 {"name": "Page API routes", "item": page},
                 {"name": "Shared services S1-S6", "item": service_items},
                 {"name": "Error cases", "item": negative}],
        "variable": [{"key": "file_url", "value": ""}, {"key": "document_id", "value": "kdoc_0001"},
                     {"key": "content_id", "value": "edu_0001"}],
    }


def environment() -> dict:
    return {"name": "MedAssist Local", "_postman_variable_scope": "environment",
            "values": [{"key": "base_url", "value": "http://127.0.0.1:8000", "enabled": True},
                       {"key": "api_key", "value": "", "type": "secret", "enabled": True}]}


def main() -> None:
    OUT.mkdir(exist_ok=True)
    (OUT / "MedAssist_Knowledge.postman_collection.json").write_text(
        json.dumps(build(), ensure_ascii=False, indent=2), encoding="utf-8")
    (OUT / "MedAssist_Local.postman_environment.json").write_text(
        json.dumps(environment(), ensure_ascii=False, indent=2), encoding="utf-8")
    print("[OK] wrote postman/MedAssist_Knowledge.postman_collection.json and postman/MedAssist_Local.postman_environment.json")


if __name__ == "__main__":
    sys.exit(main())
