"""Load real reference documents (WHO, CDC, national guidelines) through the Nourhan API.

    python scripts/ingest_corpus.py --dry-run          # check the manifest and the files only
    python scripts/ingest_corpus.py                    # upload + ingest every row that has a file

For each row of corpus/manifest.csv whose PDF/DOCX/TXT exists in corpus/files/:
  1. POST /api/files/upload                 -> file_url
  2. POST /webhook/knowledge-documents-create (N2) with title, organization, year, topic, language
  3. POST /webhook/knowledge-documents-get   (N4) until status = stored or failed
A SHA-256 of every file is kept in corpus/ingest_log.json, and the server itself refuses a file it already
has (409 DUPLICATE_DOCUMENT), so a file is never loaded twice.
The server must be running (uvicorn app.main:app --reload). Keys are read from .env / environment.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import json
import os
import sys
import time
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parent.parent
CORPUS = ROOT / "corpus"
LOG = CORPUS / "ingest_log.json"
ALLOWED = {".pdf", ".docx", ".txt"}
REQUIRED = ("key", "title", "organization", "year", "topic", "language", "filename")


def read_env_key() -> str:
    if os.environ.get("MEDASSIST_API_KEY"):
        return os.environ["MEDASSIST_API_KEY"]
    env = ROOT / ".env"
    if env.exists():
        for line in env.read_text(encoding="utf-8").splitlines():
            if line.startswith("MEDASSIST_API_KEY="):
                return line.split("=", 1)[1].strip()
    return ""


def load_manifest() -> list[dict]:
    with open(CORPUS / "manifest.csv", newline="", encoding="utf-8") as fh:
        rows = list(csv.DictReader(fh))
    for r in rows:
        missing = [c for c in REQUIRED if not (r.get(c) or "").strip()]
        if missing:
            sys.exit(f"[FAIL] manifest row '{r.get('key')}' is missing: {', '.join(missing)}")
        if r["language"] not in ("ar", "en"):
            sys.exit(f"[FAIL] manifest row '{r['key']}': language must be ar or en")
        if not r["year"].isdigit():
            sys.exit(f"[FAIL] manifest row '{r['key']}': year must be a number")
    return rows


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--base-url", default="http://127.0.0.1:8000")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--uploaded-by", default="user_001")
    ap.add_argument("--timeout", type=int, default=600, help="seconds to wait per document")
    args = ap.parse_args()

    rows = load_manifest()
    done = json.loads(LOG.read_text()) if LOG.exists() else {}
    headers = {"X-MedAssist-Key": read_env_key()}
    client = httpx.Client(base_url=args.base_url, headers=headers, timeout=120)

    todo = []
    for r in rows:
        path = CORPUS / "files" / r["filename"]
        if not path.exists():
            print(f"  skip   {r['key']}: file not found -> corpus/files/{r['filename']}")
            continue
        if path.suffix.lower() not in ALLOWED:
            print(f"  skip   {r['key']}: unsupported type {path.suffix}")
            continue
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        if digest in done:
            print(f"  skip   {r['key']}: already loaded as {done[digest]['document_id']}")
            continue
        todo.append((r, path, digest))
        print(f"  ready  {r['key']}: {path.stat().st_size / 1e6:.1f} MB  ({r['organization']} {r['year']})")

    if args.dry_run or not todo:
        print(f"[OK] dry run / nothing to do. {len(todo)} file(s) ready.")
        return
    if not headers["X-MedAssist-Key"]:
        sys.exit("[FAIL] MEDASSIST_API_KEY is empty (set it in .env)")

    failed = 0
    for r, path, digest in todo:
        print(f"\n== {r['key']}")
        with open(path, "rb") as fh:
            up = client.post("/api/files/upload", files={"file": (path.name, fh)})
        if up.status_code != 201:
            print(f"[FAIL] upload {up.status_code}: {up.text[:200]}")
            failed += 1
            continue
        body = {"file_url": up.json()["file_url"], "original_filename": path.name, "title": r["title"],
                "organization": r["organization"], "year": int(r["year"]), "topic": r["topic"],
                "language": r["language"], "uploaded_by": args.uploaded_by}
        c = client.post("/webhook/knowledge-documents-create", json=body)
        if c.status_code == 409 and c.json().get("code") == "DUPLICATE_DOCUMENT":
            print(f"  skip   {r['key']}: the server already has this exact file ({c.json().get('details')})")
            continue
        if c.status_code != 202:
            print(f"[FAIL] N2 {c.status_code}: {c.text[:200]}")
            failed += 1
            continue
        doc_id = c.json()["document_id"]
        deadline, last = time.time() + args.timeout, None
        while time.time() < deadline:
            d = client.post("/webhook/knowledge-documents-get", json={"document_id": doc_id}).json()
            if d["status"] != last:
                print(f"  {doc_id}: {d['status']}")
                last = d["status"]
            if d["status"] == "stored":
                print(f"[ OK ] {doc_id} stored, {d['chunk_count']} chunks")
                done[digest] = {"document_id": doc_id, "key": r["key"], "file": path.name,
                                "loaded_at": time.strftime("%Y-%m-%dT%H:%M:%S")}
                LOG.write_text(json.dumps(done, indent=2))
                break
            if d["status"] == "failed":
                print(f"[FAIL] {doc_id}: {d['error_message']}")
                failed += 1
                break
            time.sleep(3)
        else:
            print(f"[FAIL] {doc_id}: timed out in status '{last}'")
            failed += 1
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
