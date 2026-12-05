import json
import sys
import threading
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from mock_gateway import AUDIT_EVENTS, Handler, dispatch


def test_llm_classification_and_extraction_are_deterministic():
    status, body = dispatch('POST', '/api/llm', {'workflow_id': 'document-processing', 'prompt_version': 'classify-v1', 'source_text': 'CBC'})
    assert status == 200 and body['output']['category'] == 'laboratory'
    assert body['model'] == 'mock-medassist-deterministic-v1'
    status, body = dispatch('POST', '/api/llm', {'workflow_id': 'lab-report-analyzer', 'prompt_version': 'extract-v1'})
    assert status == 200 and len(body['output']['results']) == 3


def test_llm_failure_modes():
    assert dispatch('POST', '/api/llm', {}, {'X-Mock-Failure': 'unavailable'})[0] == 503
    assert dispatch('POST', '/api/llm', {}, {'X-Mock-Failure': 'invalid'})[1]['output'] == 'not-json'


def test_audit_uses_exact_contract_shape_and_returns_200():
    payload = {
        'actor': 'reviewer_demo', 'action': 'lab_result_reviewed',
        'workflow_id': 'proposed-lab-extraction-review', 'entity_type': 'lab_extraction',
        'entity_id': 'result_demo_001', 'model': None, 'prompt_version': None,
    }
    status, body = dispatch('POST', '/api/audit', payload)
    assert status == 200 and set(body) == {'audit_id'} and body['audit_id'].startswith('aud_')
    assert dispatch('POST', '/api/audit', {**payload, 'patient_id': 'patient_demo_001'})[0] == 400
    assert AUDIT_EVENTS[-1]['recorded_at']
    assert dispatch('POST', '/api/audit', {k: v for k, v in payload.items() if k != 'prompt_version'})[0] == 400


def test_approval_response_matches_contract_shape():
    status, body = dispatch('POST', '/api/approvals', {'entity_type': 'lab_explanation', 'entity_id': 'e1', 'decision': 'approve', 'reviewer_id': 'reviewer_demo'})
    assert status == 200
    assert set(body) == {'entity_type', 'entity_id', 'review_status', 'reviewed_by', 'reviewed_at'}
    assert body['review_status'] == 'approved'
    assert dispatch('POST', '/api/approvals', {'entity_type': 'lab_explanation', 'entity_id': 'e1', 'decision': 'approve'})[0] == 409
    assert dispatch('POST', '/api/approvals', {'entity_type': 'other', 'entity_id': 'e2', 'decision': 'approve'})[0] == 404


def test_knowledge_search_and_empty_answer():
    result = dispatch('POST', '/knowledge-search', {'query': 'Hemoglobin'})[1]
    assert result['answerable'] is True and result['total'] == 1
    assert {'chunk_id', 'text', 'score', 'relevance_label', 'source'} <= set(result['results'][0])
    empty = dispatch('POST', '/knowledge-search', {'query': 'unknown test'})[1]
    assert empty['answerable'] is False and empty['results'] == [] and empty['total'] == 0


def test_file_download_serves_raw_pdf_bytes_with_pdf_content_type():
    server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        url = f'http://127.0.0.1:{server.server_address[1]}/files/synthetic-cbc-report.pdf'
        with urllib.request.urlopen(url, timeout=3) as result:
            data = result.read()
            assert result.status == 200
            assert result.headers.get_content_type() == 'application/pdf'
            assert data.startswith(b'%PDF-')
    finally:
        server.shutdown()
        thread.join(timeout=3)
        server.server_close()
    assert dispatch('GET', '/files/../../.env')[0] == 404


def test_file_download_serves_raw_png_bytes():
    server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        url = f'http://127.0.0.1:{server.server_address[1]}/files/synthetic-bilingual-chemistry.png'
        with urllib.request.urlopen(url, timeout=3) as result:
            data = result.read()
            assert result.status == 200
            assert result.headers.get_content_type() == 'image/png'
            assert data.startswith(b'\x89PNG\r\n\x1a\n')
    finally:
        server.shutdown()
        thread.join(timeout=3)
        server.server_close()


def test_explanation_llm_response_is_bilingual_and_source_backed():
    status, body = dispatch('POST', '/api/llm', {'workflow_id': 'lab-explainer', 'prompt_version': 'explain-v1'})
    assert status == 200
    assert body['output']['text_en'] and body['output']['text_ar']
    assert body['output']['sources'][0]['document_id'] == 'knowledge_demo_001'
