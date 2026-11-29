"""Pure HTTP adapter for lab_logic. No database, network, or persistence access."""
from __future__ import annotations
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from datetime import datetime, timezone
from pathlib import Path
import sys
import os
from urllib.parse import urlsplit, unquote

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "logic"))
import lab_logic as rules


def fail(code: str, status: int, message: str = "Request could not be processed", details=None):
    body = rules.error_response(code, message, details)
    return status, body



def _origin(parts):
    scheme = (parts.scheme or "").lower()
    host = (parts.hostname or "").lower().rstrip(".")
    if not scheme or not host:
        return None
    try:
        port = parts.port
    except ValueError:
        return None
    if port is None:
        port = 443 if scheme == "https" else 80 if scheme == "http" else None
    return (scheme, host, port) if port is not None else None


def validate_file_url(file_url: str, allowed_origin: str | None) -> bool:
    """Allow only HTTP(S) URLs on the configured gateway origin; reject traversal/userinfo."""
    if not isinstance(file_url, str) or not allowed_origin:
        return False
    try:
        target = urlsplit(file_url)
        allowed = urlsplit(allowed_origin)
        if target.scheme.lower() not in {"http", "https"}:
            return False
        if target.username is not None or target.password is not None or target.fragment:
            return False
        if _origin(target) is None or _origin(target) != _origin(allowed):
            return False
        path = target.path
        # Decode repeatedly so double-encoded dot segments cannot bypass the check.
        for _ in range(8):
            decoded = unquote(path)
            if decoded == path:
                break
            path = decoded
        else:
            return False
        if "\\" in path or any(segment == ".." for segment in path.split("/")):
            return False
        return True
    except (TypeError, ValueError):
        return False


def dispatch(path: str, payload: dict):
    if not isinstance(payload, dict):
        return fail("INVALID_INPUT", 400)
    if path == "/validate/list-filters":
        category = payload.get("category")
        status_value = payload.get("status")
        limit = payload.get("limit", 20)
        offset = payload.get("offset", 0)
        invalid = []
        if category is not None and category not in rules.ALLOWED_CATEGORIES: invalid.append("category")
        if status_value is not None and status_value not in {"uploaded", "processing", "needs_review", "validated", "failed"}: invalid.append("status")
        if not isinstance(limit, int) or isinstance(limit, bool) or not 1 <= limit <= 100: invalid.append("limit")
        if not isinstance(offset, int) or isinstance(offset, bool) or offset < 0: invalid.append("offset")
        if invalid: return fail("INVALID_INPUT", 400, details=invalid)
        return 200, {"valid": True}
    if path == "/validate/document-input":
        missing = rules.validate_document_input(payload)
        if missing:
            return fail("INVALID_INPUT", 400, details=missing)
        if not rules.allowed_file(payload.get("original_filename", "")):
            return fail("UNSUPPORTED_FILE_TYPE", 400, "Only PDF, PNG or JPG files are supported.")
        allowed_origin = os.getenv("ALLOWED_FILE_ORIGIN") or os.getenv("GATEWAY_URL") or "http://mock-gateway:8082"
        if not validate_file_url(payload.get("file_url"), allowed_origin):
            return fail("INVALID_INPUT", 400, details=["file_url"])
        return 200, {"valid": True, "file_type": Path(payload["original_filename"]).suffix.lower().lstrip(".")}
    if path == "/validate/classification-output":
        output = payload.get("output")
        if not isinstance(output, dict):
            return fail("AI_INVALID_OUTPUT", 502)
        category = output.get("category")
        page_count = output.get("page_count")
        extracted_text = output.get("extracted_text")
        report_date = output.get("report_date")
        if category not in rules.ALLOWED_CATEGORIES or not isinstance(page_count, int) or page_count < 1 or not isinstance(extracted_text, str) or not extracted_text.strip():
            return fail("AI_INVALID_OUTPUT", 502)
        if report_date is not None:
            try:
                from datetime import date
                date.fromisoformat(report_date)
            except (TypeError, ValueError):
                return fail("AI_INVALID_OUTPUT", 502)
        return 200, {"valid": True, "category": category, "page_count": page_count, "extracted_text": extracted_text, "report_date": report_date}
    if path == "/validate/explanation-output":
        output = payload.get("output")
        passages = payload.get("passages")
        if not isinstance(output, dict) or not isinstance(passages, list) or not rules.validate_sources(True, passages):
            return fail("AI_INVALID_OUTPUT", 502)
        if not isinstance(output.get("text_en"), str) or not output["text_en"].strip() or not isinstance(output.get("text_ar"), str) or not output["text_ar"].strip():
            return fail("AI_INVALID_OUTPUT", 502)
        sources = output.get("sources")
        if not isinstance(sources, list) or not sources:
            return fail("AI_INVALID_OUTPUT", 502)
        passage_keys = {(source.get("document_id"), source.get("title"), source.get("organization"), source.get("year"), source.get("page"), source.get("topic"), source.get("url")) for p in passages if isinstance(p, dict) for source in [p.get("source", p)] if isinstance(source, dict)}
        for source in sources:
            if not isinstance(source, dict) or (source.get("document_id"), source.get("title"), source.get("organization"), source.get("year"), source.get("page"), source.get("topic"), source.get("url")) not in passage_keys:
                return fail("AI_INVALID_OUTPUT", 502)
        return 200, {"valid": True, "text_en": output["text_en"], "text_ar": output["text_ar"], "sources": sources}
    if path == "/parse/lab-results":
        source = payload.get("source_text")
        candidates = payload.get("results")
        if not isinstance(source, str):
            return fail("INVALID_INPUT", 400, details=["source_text"])
        if not isinstance(candidates, list):
            return fail("AI_INVALID_OUTPUT", 502)
        parsed = []
        for candidate in candidates:
            if not isinstance(candidate, dict):
                candidate = {}
            result = rules.validate_extraction_candidate(candidate, source)
            parsed.append(result)
        return 200, {"results": parsed}
    if path == "/review/decide":
        extraction = payload.get("extraction")
        request = payload.get("request")
        reviewer = payload.get("reviewer_id")
        if not isinstance(extraction, dict) or not isinstance(request, dict) or not isinstance(reviewer, str) or not reviewer:
            return fail("INVALID_INPUT", 400, details=["extraction", "request", "reviewer_id"])
        try:
            updated = rules.apply_review(extraction, request, reviewer, datetime.now(timezone.utc).isoformat())
        except ValueError as exc:
            code = str(exc)
            mapping = {"VERSION_CONFLICT": ("VERSION_CONFLICT", 409), "ALREADY_REVIEWED": ("ALREADY_REVIEWED", 409), "INVALID_INPUT": ("INVALID_INPUT", 400)}
            safe_code, status = mapping.get(code, ("INVALID_INPUT", 400))
            return fail(safe_code, status)
        return 200, {"extraction": updated}
    if path == "/select/validated-observations":
        extractions = payload.get("extractions")
        if not isinstance(extractions, list):
            return fail("INVALID_INPUT", 400, details=["extractions"])
        return 200, {"observations": rules.select_validated_observations(extractions)}
    if path == "/trend/build":
        observations = payload.get("observations")
        if not isinstance(observations, list):
            return fail("INVALID_INPUT", 400, details=["observations"])
        # Rows without dates are deliberately excluded; invalid dates are excluded too.
        dated = []
        for row in observations:
            if not isinstance(row, dict) or not row.get("observed_on"):
                continue
            try:
                from datetime import date
                date.fromisoformat(row["observed_on"])
            except (TypeError, ValueError):
                continue
            dated.append(row)
        if dated and not rules.can_chart_as_one_series(dated):
            return fail("MIXED_UNITS", 422, "Trend cannot be displayed for mixed patient, test or unit values.")
        ordered = sorted(dated, key=lambda row: row["observed_on"])
        return 200, {"observations": ordered, "text_alternative": rules.build_trend_text_alternative(ordered)}
    if path == "/check/explanation-input":
        if not all(payload.get(k) for k in ("patient_id", "document_id", "test_name")):
            return fail("INVALID_INPUT", 400, details=[k for k in ("patient_id", "document_id", "test_name") if not payload.get(k)])
        if payload.get("review_status") != "verified":
            return fail("INVALID_INPUT", 409, "Only validated results can be used to request an explanation.")
        try:
            query = rules.build_knowledge_query(payload["test_name"])
        except ValueError:
            return fail("INVALID_INPUT", 400)
        return 200, {"retrieval_query": query}
    return fail("NOT_FOUND", 404)


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
            payload = json.loads(self.rfile.read(length) or b"{}")
            status, body = dispatch(self.path, payload)
        except (ValueError, TypeError, json.JSONDecodeError):
            status, body = fail("INVALID_INPUT", 400)
        data = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(status); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(data))); self.end_headers(); self.wfile.write(data)
    def log_message(self, *_args):
        return

if __name__ == "__main__":
    ThreadingHTTPServer(("0.0.0.0", 8081), Handler).serve_forever()
