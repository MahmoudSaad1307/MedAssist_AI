"""Deterministic synthetic-only gateway double. Never forwards to real providers."""
from __future__ import annotations
import json
import mimetypes
from datetime import datetime, timezone
import os
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse, unquote

ROOT = Path(__file__).resolve().parents[2]
FIXTURES = ROOT / 'scripts' / 'ocr-fixtures'
GENERATED_FIXTURES = ROOT / 'n8n' / 'fixtures'
MOCK_FILES = Path(__file__).resolve().parent / 'fixtures'
APPROVALS: dict[str, str] = {'explanation_approved_001': 'approved'}
AUDIT_EVENTS: list[dict] = []
SAMPLES = Path(__file__).resolve().parents[1] / 'samples'
AUDIT_KEYS = {'actor', 'action', 'workflow_id', 'entity_type', 'entity_id', 'model', 'prompt_version'}


def response(status, body):
    return status, body


def _mock_extract_lab_results(source_text: str) -> list[dict]:
    """Small deterministic mock-LLM substitute: extracts only explicit fixture lines."""
    specs = [
        ('Hemoglobin', ('hemoglobin',), ('g/dL', 'g/L')),
        ('White blood cells', ('white blood cells',), ('10^9/L', 'x10^9/L')),
        ('Platelets', ('platelets',), ('10^9/L', 'x10^9/L')),
        ('Urine nitrite', ('urine nitrite', 'nitrite'), ()),
        ('Glucose', ('glucose',), ('mg/dL', 'mmol/L')),
        ('Thyroid stimulating hormone', ('thyroid stimulating hormone', 'tsh'), ('mIU/L',)),
        ('Total cholesterol', ('total cholesterol',), ('mg/dL',)),
    ]
    results = []
    for page_number, page_text in enumerate(source_text.split('\f'), start=1):
        for line in page_text.splitlines():
            stripped = line.strip()
            if not stripped:
                continue
            lower = stripped.casefold()
            for name, aliases, units in specs:
                if not any(alias in lower for alias in aliases):
                    continue
                after_label = stripped
                for alias in aliases:
                    match = re.search(re.escape(alias), stripped, re.IGNORECASE)
                    if match:
                        after_label = stripped[match.end():]
                        break
                numeric = re.search(r'(?<![A-Za-z])([0-9]+(?:\.[0-9]+)?)', after_label.split('reference', 1)[0], re.IGNORECASE)
                qualitative = re.search(r'\b(Negative|Positive|Trace|Absent|Present)\b', after_label, re.IGNORECASE)
                value_text = numeric.group(1) if numeric else (qualitative.group(1).capitalize() if qualitative else None)
                if value_text is None:
                    continue
                unit = next((unit for unit in units if unit.casefold() in lower), None)
                if unit is None and re.search(r'10\s*[~*^%]*\s*9\s*/\s*[l1]', lower):
                    unit = '10^9/L'
                if unit is None and re.search(r'm[l1]u\s*/\s*l', lower):
                    unit = 'mIU/L'
                reference = None
                ref_part = re.split(r'reference(?: range)?\s*[:=]?', stripped, flags=re.IGNORECASE)
                if len(ref_part) > 1:
                    tail = ref_part[1]
                    one = re.search(r'(?:<=|>=|<|>|≤|≥)\s*[0-9]+(?:\.[0-9]+)?', tail)
                    pair = re.search(r'[0-9]+(?:\.[0-9]+)?\s*(?:-|–|to)\s*[0-9]+(?:\.[0-9]+)?', tail, re.IGNORECASE)
                    if one:
                        reference = one.group(0).replace(' ', '')
                    elif pair:
                        reference = pair.group(0).replace(' ', '')
                if reference is None:
                    one = re.search(r'(?:<=|>=|<|>|≤|≥)\s*[0-9]+(?:\.[0-9]+)?', stripped)
                    pair = re.search(r'[0-9]+(?:\.[0-9]+)?\s*(?:-|–|to)\s*[0-9]+(?:\.[0-9]+)?', stripped, re.IGNORECASE)
                    if one:
                        reference = one.group(0).replace(' ', '')
                    elif pair:
                        reference = pair.group(0).replace(' ', '')
                results.append({
                    'test_name': name,
                    'value_text': value_text,
                    'unit': unit,
                    'reference_range_text': reference,
                    'source_page': page_number,
                    'source_excerpt': stripped,
                    'confidence': 0.99,
                })
                break
    return results


def _find_file(name: str) -> Path | None:
    safe_name = Path(unquote(name)).name
    for folder in (GENERATED_FIXTURES, MOCK_FILES, FIXTURES, SAMPLES):
        candidate = folder / safe_name
        if candidate.is_file():
            return candidate
    return None


def dispatch(method: str, path: str, payload: dict | None = None, headers: dict | None = None):
    payload = payload or {}
    headers = headers or {}
    failure = headers.get('X-Mock-Failure', '') or str(payload.get('mock_failure', ''))
    if path == '/api/llm' and method == 'POST':
        if failure == 'unavailable':
            return response(503, {'error': 'AI service unavailable', 'code': 'AI_UNAVAILABLE'})
        if failure == 'invalid':
            return response(200, {'output': 'not-json', 'model': 'mock-medassist-deterministic-v1'})
        prompt = str(payload.get('prompt_version', '')).lower() + ' ' + str(payload.get('workflow_id', '')).lower()
        if 'classif' in prompt or 'document' in prompt:
            source = str(payload.get('source_text', ''))
            output = {'category': 'laboratory', 'page_count': max(1, source.count('\f') + 1), 'extracted_text': source, 'report_date': '2026-11-06'}
        elif 'explain' in prompt:
            output = {'text_en': 'This synthetic explanation describes the laboratory measurement using only the supplied reference passages.', 'text_ar': 'يصف هذا الشرح الاصطناعي القياس المعملي بالاعتماد على المقاطع المرجعية المقدمة فقط.', 'sources': [{'document_id': 'knowledge_demo_001', 'title': 'Synthetic laboratory reference', 'organization': 'MedAssist Demo', 'year': 2026, 'page': 1, 'topic': 'laboratory measurement', 'url': 'https://example.invalid/synthetic-reference'}]}
        else:
            source = str(payload.get('source_text', ''))
            extracted = _mock_extract_lab_results(source)
            if not extracted:
                extracted = [
                    {'test_name': 'Hemoglobin', 'value_text': '13.8', 'unit': 'g/dL', 'reference_range_text': '12.0-16.0', 'source_page': 1, 'source_excerpt': 'Hemoglobin 13.8 g/dL 12.0 - 16.0', 'confidence': 0.99},
                    {'test_name': 'White blood cells', 'value_text': '7.4', 'unit': '10^9/L', 'reference_range_text': '4.0-11.0', 'source_page': 1, 'source_excerpt': 'White blood cells 7.4 10^9/L 4.0 - 11.0', 'confidence': 0.97},
                    {'test_name': 'Platelets', 'value_text': '248', 'unit': '10^9/L', 'reference_range_text': '150-400', 'source_page': 1, 'source_excerpt': 'Platelets 248 10^9/L 150 - 400', 'confidence': 0.98},
                ]
            output = {'report_date': '2026-11-06', 'results': extracted}
        return response(200, {'output': output, 'model': 'mock-medassist-deterministic-v1'})
    if path == '/api/audit' and method == 'POST':
        if set(payload) != AUDIT_KEYS:
            return response(400, {'error': 'Invalid audit record', 'code': 'INVALID_INPUT'})
        required_strings = ('actor', 'action', 'workflow_id', 'entity_type', 'entity_id')
        if any(not isinstance(payload.get(key), str) or not payload[key].strip() for key in required_strings):
            return response(400, {'error': 'Invalid audit record', 'code': 'INVALID_INPUT'})
        if any(payload.get(key) is not None and not isinstance(payload.get(key), str) for key in ('model', 'prompt_version')):
            return response(400, {'error': 'Invalid audit record', 'code': 'INVALID_INPUT'})
        AUDIT_EVENTS.append({**payload, 'recorded_at': datetime.now(timezone.utc).isoformat()})
        return response(200, {'audit_id': f'aud_{len(AUDIT_EVENTS):06d}'})
    if path == '/api/approvals' and method == 'POST':
        entity_id = payload.get('entity_id')
        if payload.get('entity_type') != 'lab_explanation' or not entity_id or str(entity_id).startswith('missing'):
            return response(404, {'error': 'Entity not found', 'code': 'ENTITY_NOT_FOUND'})
        if payload.get('simulate_already_reviewed') or (entity_id in APPROVALS and APPROVALS[entity_id] != 'pending'):
            return response(409, {'error': 'Already reviewed', 'code': 'ALREADY_REVIEWED'})
        decision = payload.get('decision')
        if decision not in {'approve', 'edit', 'reject'}:
            return response(400, {'error': 'Invalid approval decision', 'code': 'INVALID_INPUT'})
        if decision == 'reject' and not payload.get('reason'):
            return response(400, {'error': 'A reason is required', 'code': 'INVALID_INPUT'})
        review_status = 'rejected' if decision == 'reject' else 'approved'
        APPROVALS[entity_id] = review_status
        return response(200, {'entity_type': 'lab_explanation', 'entity_id': entity_id, 'review_status': review_status, 'reviewed_by': payload.get('reviewer_id') or 'gateway_demo_reviewer', 'reviewed_at': '2026-11-06T10:00:00+02:00'})
    if path.startswith('/files/') and method == 'GET':
        candidate = _find_file(path.rsplit('/', 1)[-1])
        if candidate is None:
            return response(404, {'error': 'Source file not found', 'code': 'DOCUMENT_NOT_FOUND'})
        return response(200, candidate.read_bytes())
    if path == '/knowledge-search' and method == 'POST':
        query = str(payload.get('query', '')).strip().lower()
        if payload.get('mock_no_passages') is True or query not in {'hemoglobin', 'wbc', 'white_blood_cell_count', 'platelets', 'glucose', 'tsh', 'total_cholesterol'}:
            return response(200, {'query': query, 'answerable': False, 'message': 'No reliable source found for this question', 'results': [], 'total': 0})
        source = {'document_id': 'knowledge_demo_001', 'title': 'Synthetic laboratory reference', 'organization': 'MedAssist Demo', 'year': 2026, 'page': 1, 'topic': query, 'url': 'https://example.invalid/synthetic-reference'}
        return response(200, {'query': query, 'answerable': True, 'message': None, 'results': [{'chunk_id': 'chunk_demo_001', 'text': 'This synthetic reference describes the purpose and reporting context of the laboratory measurement. It does not interpret an individual patient result.', 'score': 0.91, 'relevance_label': 'high', 'source': source}], 'total': 1})
    return response(404, {'error': 'Not found', 'code': 'NOT_FOUND'})


class Handler(BaseHTTPRequestHandler):
    def _send(self, status, body, content_type='application/json'):
        if isinstance(body, bytes):
            data = body
        elif isinstance(body, str):
            data = body.encode()
        else:
            data = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header('Content-Type', content_type)
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if os.getenv('MEDASSIST_WEBHOOK_KEY') and self.headers.get('X-MedAssist-Key') != os.getenv('MEDASSIST_WEBHOOK_KEY'):
            self._send(401, {'error': 'Unauthorized', 'code': 'UNAUTHORIZED'})
            return
        path = urlparse(self.path).path
        status, body = dispatch('GET', path, headers=dict(self.headers))
        if isinstance(body, bytes):
            filename = path.rsplit('/', 1)[-1]
            content_type = mimetypes.guess_type(filename)[0] or 'application/octet-stream'
            self._send(status, body, content_type)
        else:
            self._send(status, body)

    def do_POST(self):
        if os.getenv('MEDASSIST_WEBHOOK_KEY') and self.headers.get('X-MedAssist-Key') != os.getenv('MEDASSIST_WEBHOOK_KEY'):
            self._send(401, {'error': 'Unauthorized', 'code': 'UNAUTHORIZED'})
            return
        try:
            payload = json.loads(self.rfile.read(int(self.headers.get('Content-Length', '0'))) or b'{}')
        except (ValueError, json.JSONDecodeError):
            payload = {}
        status, body = dispatch('POST', urlparse(self.path).path, payload, dict(self.headers))
        self._send(status, body)

    def log_message(self, *_args):
        return


if __name__ == '__main__':
    ThreadingHTTPServer(('0.0.0.0', 8082), Handler).serve_forever()
