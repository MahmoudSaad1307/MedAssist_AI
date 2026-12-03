"""Check Nourhan's endpoints N1-N10 against the API contract on a RUNNING server.

    python scripts/verify_nourhan_api.py                     # read-only checks (no AI cost beyond embeddings)
    python scripts/verify_nourhan_api.py --include-generate  # also runs N9 (uses the LLM) and N8/N10 checks
    python scripts/verify_nourhan_api.py --include-reingest  # also re-processes the first stored document (N6)

PASS = matches the contract.  FAIL = breaks the contract.  WARN = needs a human look.
Exit code is 1 if anything FAILED.
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parent))
from ingest_corpus import CORPUS, read_env_key  # noqa: E402

SOURCE = {"document_id", "title", "organization", "year", "page", "topic", "url"}
DOC = {"document_id", "title", "organization", "year", "topic", "language", "status", "chunk_count",
       "error_message", "uploaded_at"}
N1_RESULT = {"chunk_id", "text", "score", "relevance_label", "source"}
N7_ITEM = {"content_id", "topic", "language", "title", "review_status", "updated_at"}
N8 = {"content_id", "topic", "language", "title", "text", "caption", "image", "audio", "sources", "review_status",
      "reviewed_by", "reviewed_at", "translations", "updated_at"}
N10_ITEM = {"content_id", "topic", "language", "title", "text", "caption", "alt_text", "audio_transcript",
            "source_passages", "created_at"}
NO_FILTERS = {"organization": None, "topic": None, "year_from": None}

results: list[tuple[str, str, str]] = []


def rec(status: str, name: str, detail: str = "") -> None:
    results.append((status, name, detail))
    print(f"[{status:4}] {name}" + (f"  -> {detail}" if detail else ""))


def check(cond: bool, name: str, detail: str = "") -> bool:
    rec("PASS" if cond else "FAIL", name, "" if cond else detail)
    return cond


# Optional fields added by this project (see CONTRACT_NOTES.md); they are allowed, not required.
OPTIONAL = {"N10": {"image", "audio_url", "safety_flags"}, "N8": {"safety_flags"}}


def fields(obj: dict, expected: set[str], optional: set[str] = frozenset()) -> str:
    got = set(obj) - set(optional)
    parts = []
    if expected - got:
        parts.append(f"missing {sorted(expected - got)}")
    if got - expected:
        parts.append(f"extra {sorted(got - expected)}")
    return "; ".join(parts)


def is_error(r: httpx.Response, status: int, code: str) -> bool:
    try:
        b = r.json()
    except ValueError:
        return False
    return r.status_code == status and b.get("code") == code and isinstance(b.get("error"), str)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--base-url", default="http://127.0.0.1:8000")
    ap.add_argument("--include-generate", action="store_true")
    ap.add_argument("--include-reingest", action="store_true")
    args = ap.parse_args()

    key = read_env_key()
    c = httpx.Client(base_url=args.base_url, headers={"X-MedAssist-Key": key}, timeout=120)
    post = lambda path, body: c.post(f"/webhook/{path}", json=body)  # noqa: E731

    # ---------------------------------------------------------------- server + auth
    try:
        h = httpx.get(f"{args.base_url}/health", timeout=10).json()
    except Exception as exc:
        sys.exit(f"[FAIL] server not reachable at {args.base_url}: {exc}")
    print("health:", json.dumps(h)[:300])
    r = httpx.post(f"{args.base_url}/webhook/knowledge-documents-list", json={})
    check(is_error(r, 401, "UNAUTHORIZED"), "Auth: request without key gives 401 UNAUTHORIZED", r.text[:150])

    # ---------------------------------------------------------------- N3 / N4
    r = post("knowledge-documents-list", {"status": None, "topic": None, "limit": 100})
    docs = []
    if check(r.status_code == 200, "N3 list returns 200", r.text[:150]):
        b = r.json()
        docs = b["items"]
        check(set(b) == {"items", "total"} and b["total"] == len(docs), "N3 shape {items,total}")
        if docs:
            check(not fields(docs[0], DOC), "N3 item has exactly the contract fields", fields(docs[0], DOC))
        stored = [d for d in docs if d["status"] == "stored"]
        bad = [d["document_id"] for d in docs if d["status"] == "failed"]
        rec("PASS" if not bad else "WARN", f"Knowledge base: {len(stored)} stored, {len(bad)} failed",
            ", ".join(bad))
        if not stored:
            rec("FAIL", "No stored documents: run scripts/ingest_corpus.py first")
        orgs = sorted({d["organization"] or "?" for d in stored})
        print("        organisations loaded:", orgs)
        synthetic = [d["document_id"] for d in stored if "demo" in (d["organization"] or "").lower()
                     or "synthetic" in d["title"].lower()]
        if synthetic:
            rec("WARN", "Synthetic demo documents are still in the knowledge base", ", ".join(synthetic))
        r = post("knowledge-documents-list", {"status": "bogus", "limit": 5})
        check(is_error(r, 400, "INVALID_INPUT"), "N3 bad status gives 400 INVALID_INPUT", r.text[:150])
    first = next((d for d in docs if d["status"] == "stored"), None)
    if first:
        r = post("knowledge-documents-get", {"document_id": first["document_id"]})
        check(r.status_code == 200 and not fields(r.json(), DOC), "N4 get one document", r.text[:150])
    r = post("knowledge-documents-get", {"document_id": "kdoc_9999"})
    check(is_error(r, 404, "DOCUMENT_NOT_FOUND"), "N4 unknown id gives 404 DOCUMENT_NOT_FOUND", r.text[:150])
    r = post("knowledge-documents-get", {})
    check(is_error(r, 400, "INVALID_INPUT"), "N4 empty body gives 400 INVALID_INPUT", r.text[:150])

    # ---------------------------------------------------------------- N2 errors, N5 errors
    r = post("knowledge-documents-create", {"file_url": "http://x/y.exe", "title": "t", "language": "en"})
    check(is_error(r, 400, "UNSUPPORTED_FILE_TYPE"), "N2 .exe gives 400 UNSUPPORTED_FILE_TYPE", r.text[:150])
    r = post("knowledge-documents-create", {"file_url": "http://127.0.0.1:9/none.pdf", "title": "t",
                                            "language": "en", "original_filename": "none.pdf"})
    check(is_error(r, 404, "FILE_NOT_FOUND"), "N2 missing file gives 404 FILE_NOT_FOUND", r.text[:150])
    r = post("knowledge-documents-create", {})
    check(is_error(r, 400, "INVALID_INPUT"), "N2 empty body gives 400 INVALID_INPUT", r.text[:150])
    r = post("knowledge-documents-delete", {"document_id": "kdoc_9999"})
    check(is_error(r, 404, "DOCUMENT_NOT_FOUND"), "N5 unknown id gives 404 DOCUMENT_NOT_FOUND", r.text[:150])
    r = post("knowledge-documents-reingest", {"document_id": "kdoc_9999"})
    check(is_error(r, 404, "DOCUMENT_NOT_FOUND"), "N6 unknown id gives 404 DOCUMENT_NOT_FOUND", r.text[:150])

    # ---------------------------------------------------------------- N1 contract + errors
    q = {"query": "What does a high HbA1c mean?", "language": "en", "filters": NO_FILTERS, "top_k": 5}
    r = post("knowledge-search", q)
    if check(r.status_code == 200, "N1 search returns 200", r.text[:200]):
        b = r.json()
        check(set(b) == {"query", "answerable", "message", "results", "total"}, "N1 top-level fields",
              fields(b, {"query", "answerable", "message", "results", "total"}))
        check(b["total"] == len(b["results"]), "N1 total equals number of results")
        for x in b["results"][:1]:
            check(not fields(x, N1_RESULT), "N1 result fields", fields(x, N1_RESULT))
            check(not fields(x["source"], SOURCE), "N1 source fields", fields(x["source"], SOURCE))
        sc = [x["score"] for x in b["results"]]
        check(sc == sorted(sc, reverse=True) and all(0 <= s <= 1 for s in sc), "N1 scores in 0..1, best first")
    for body, code, label in [
        ({**q, "language": "fr"}, "UNSUPPORTED_LANGUAGE", "language fr"),
        ({**q, "top_k": 11}, "INVALID_INPUT", "top_k 11"),
        ({**q, "query": "x" * 501}, "INVALID_INPUT", "query over 500 chars"),
        ({"query": "hi", "language": "en"}, "INVALID_INPUT", "missing filters"),
    ]:
        r = post("knowledge-search", body)
        check(is_error(r, 400, code), f"N1 {label} gives 400 {code}", r.text[:150])

    # ---------------------------------------------------------------- N1 quality (golden questions)
    gq_path = CORPUS / "golden_questions.json"
    if gq_path.exists() and first:
        gq = json.loads(gq_path.read_text(encoding="utf-8"))
        print("\n-- retrieval quality (golden questions) --")
        for g in gq["answerable"]:
            r = post("knowledge-search", {"query": g["query"], "language": g["language"], "filters": NO_FILTERS,
                                          "top_k": 5}).json()
            titles = [x["source"]["title"].lower() for x in r.get("results", [])]
            expected = g["expect_title_contains"]
            expected = [expected] if isinstance(expected, str) else expected
            hit = any(e.lower() in t for e in expected for t in titles)
            top = r["results"][0]["score"] if r.get("results") else 0
            rec("PASS" if hit else "WARN", f"Golden: {g['query'][:55]}", f"top score {top}, hit={hit}")
        for g in gq["must_decline"]:
            r = post("knowledge-search", {"query": g["query"], "language": g["language"], "filters": NO_FILTERS,
                                          "top_k": 5}).json()
            rec("PASS" if r.get("answerable") is False else "WARN",
                f"Must decline: {g['query'][:50]}",
                "" if r.get("answerable") is False else
                f"answered with top score {r['results'][0]['score']}: RAISE RAG_MIN_SCORE in .env")

    # ---------------------------------------------------------------- N7 / N8 / N10
    r = post("education-list", {"audience": "patient", "topic": None, "language": None})
    items = []
    if check(r.status_code == 200, "N7 patient list returns 200", r.text[:150]):
        items = r.json()["items"]
        check(all(i["review_status"] == "approved" for i in items), "N7 patient list has ONLY approved items")
        if items:
            check(not fields(items[0], N7_ITEM), "N7 item fields", fields(items[0], N7_ITEM))
    r = post("education-list", {"audience": "doctor", "topic": None, "language": "fr"})
    check(is_error(r, 400, "UNSUPPORTED_LANGUAGE"), "N7 language fr gives 400 UNSUPPORTED_LANGUAGE", r.text[:150])
    r = post("education-list", {"audience": "nurse"})
    check(is_error(r, 400, "INVALID_INPUT"), "N7 bad audience gives 400 INVALID_INPUT", r.text[:150])
    r = post("education-get", {"content_id": "edu_9999", "audience": "doctor"})
    check(is_error(r, 404, "CONTENT_NOT_FOUND"), "N8 unknown id gives 404 CONTENT_NOT_FOUND", r.text[:150])
    r = post("education-pending-list", {"language": None, "limit": 50})
    pending = []
    if check(r.status_code == 200, "N10 pending list returns 200", r.text[:150]):
        pending = r.json()["items"]
        check(len(pending) == r.json()["total"], "N10 total equals number of items")
        if pending:
            check(not fields(pending[0], N10_ITEM, OPTIONAL["N10"]), "N10 item fields", fields(pending[0], N10_ITEM, OPTIONAL["N10"]))
            check(all(p["source_passages"] for p in pending), "N10 every item has source_passages")

    # ---------------------------------------------------------------- N9 (LLM) - optional
    r = post("education-generate", {"topic": "x", "languages": ["fr"], "requested_by": "user_001"})
    check(is_error(r, 400, "UNSUPPORTED_LANGUAGE"), "N9 language fr gives 400 UNSUPPORTED_LANGUAGE", r.text[:150])
    r = post("education-generate", {})
    check(is_error(r, 400, "INVALID_INPUT"), "N9 empty body gives 400 INVALID_INPUT", r.text[:150])
    if args.include_generate and first:
        r = post("education-generate", {"topic": "zxqv unrelated nonsense topic", "languages": ["en"],
                                        "requested_by": "user_001"})
        rec("PASS" if is_error(r, 422, "NO_SOURCES_FOUND") else "WARN",
            "N9 nonsense topic should give 422 NO_SOURCES_FOUND (never invent content)", f"{r.status_code} {r.text[:120]}")
        r = post("education-generate", {"topic": "hypertension", "languages": ["en", "ar"],
                                        "requested_by": "user_001"})
        if check(r.status_code == 201, "N9 generate returns 201", r.text[:200]):
            new = r.json()["items"]
            check(all(i["review_status"] == "pending" for i in new), "N9 new items are pending")
            cid = new[0]["content_id"]
            r = post("education-get", {"content_id": cid, "audience": "patient"})
            check(is_error(r, 403, "CONTENT_NOT_APPROVED"), "N8 patient cannot read pending: 403 CONTENT_NOT_APPROVED")
            r = post("education-get", {"content_id": cid, "audience": "doctor"})
            if check(r.status_code == 200, "N8 doctor can read pending", r.text[:150]):
                b = r.json()
                check(not fields(b, N8, OPTIONAL["N8"]), "N8 fields", fields(b, N8, OPTIONAL["N8"]))
                check(len(b["sources"]) > 0, "N8 sources not empty")
                check(bool(b["audio"]["transcript"]), "N8 audio.transcript filled")
                check(b["image"] is None or (b["image"]["alt_text"] and b["caption"]), "N8 image has alt_text + caption")
                check(b["image"] is not None and bool(b["image"]["url"]), "N8 multimedia: image present")
                check(bool(b["audio"]["url"]), "N8 multimedia: audio present (text-to-speech was available)")
                check(not [f for f in b.get("safety_flags", []) if f["severity"] == "blocking"],
                      "N8 no blocking safety flag (dosing / diagnosis)", str(b.get("safety_flags")))
                print("        generated text (READ IT against the sources):\n        ", b["text"][:400].replace("\n", " "))
    else:
        rec("WARN", "N9 generation not tested (run with --include-generate)")

    # ---------------------------------------------------------------- N6 - optional
    if args.include_reingest and first:
        r = post("knowledge-documents-reingest", {"document_id": first["document_id"]})
        if check(r.status_code == 202 and r.json() == {"document_id": first["document_id"], "status": "uploaded"},
                 "N6 reingest returns 202 + status uploaded", r.text[:150]):
            for _ in range(200):
                d = post("knowledge-documents-get", {"document_id": first["document_id"]}).json()
                if d["status"] in ("stored", "failed"):
                    break
                time.sleep(3)
            check(d["status"] == "stored", "N6 document is stored again", d.get("error_message") or d["status"])

    # ---------------------------------------------------------------- summary
    n = {s: sum(1 for x in results if x[0] == s) for s in ("PASS", "WARN", "FAIL")}
    print(f"\nSUMMARY: {n['PASS']} passed, {n['WARN']} warnings, {n['FAIL']} failed")
    sys.exit(1 if n["FAIL"] else 0)


if __name__ == "__main__":
    main()
