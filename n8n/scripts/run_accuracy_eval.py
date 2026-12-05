#!/usr/bin/env python3
"""Offline fixture evaluation: OCR service -> mock LLM -> pure extraction validation."""
from __future__ import annotations
import argparse
import json
import mimetypes
import os
import shutil
import subprocess
import sys
import urllib.error
import urllib.request
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
N8N = ROOT / 'n8n'
FIXTURES = N8N / 'fixtures'
DEFAULT_REPORT = ROOT / 'docs' / 'marwan' / 'ACCURACY_REPORT.md'

sys.path.insert(0, str(N8N / 'ocr-service'))
sys.path.insert(0, str(N8N / 'mock-gateway'))
sys.path.insert(0, str(N8N / 'logic-service'))


def llm_output(source_text: str, gateway_url: str | None) -> dict:
    result_schema = {
        'type': 'object',
        'additionalProperties': False,
        'required': ['report_date', 'results'],
        'properties': {
            'report_date': {'type': ['string', 'null']},
            'results': {
                'type': 'array',
                'items': {
                    'type': 'object',
                    'additionalProperties': False,
                    'required': ['test_name', 'value_text', 'unit', 'reference_range_text', 'source_page', 'source_excerpt', 'confidence'],
                    'properties': {
                        'test_name': {'type': 'string'},
                        'value_text': {'type': 'string'},
                        'unit': {'type': ['string', 'null']},
                        'reference_range_text': {'type': ['string', 'null']},
                        'source_page': {'type': 'integer'},
                        'source_excerpt': {'type': 'string'},
                        'confidence': {'type': ['number', 'null']},
                    },
                },
            },
        },
    }
    payload = {
        'workflow_id': 'lab-report-analyzer',
        'prompt_version': 'extract-v1',
        'temperature': 0.1,
        'source_text': source_text,
        'response_schema': result_schema,
    }
    if not gateway_url:
        from mock_gateway import dispatch
        status, body = dispatch('POST', '/api/llm', payload)
        if status != 200 or not isinstance(body.get('output'), dict):
            raise RuntimeError('Mock LLM returned an invalid response')
        return body['output']
    url = gateway_url.rstrip('/') + '/api/llm'
    headers = {'Content-Type': 'application/json'}
    key = os.getenv('MEDASSIST_WEBHOOK_KEY')
    if key:
        headers['X-MedAssist-Key'] = key
    request = urllib.request.Request(url, data=json.dumps(payload).encode(), headers=headers, method='POST')
    try:
        with urllib.request.urlopen(request, timeout=90) as result:
            body = json.loads(result.read())
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
        raise RuntimeError('Gateway extraction request failed') from exc
    if not isinstance(body, dict) or not isinstance(body.get('output'), dict):
        raise RuntimeError('Gateway returned an invalid extraction response')
    return body['output']


def field_value(row: dict, field: str):
    if field == 'reference_range.text':
        return row.get('reference_range_text') if 'reference_range_text' in row else row.get('reference_range', {}).get('text')
    if field == 'reference_range.low':
        return row.get('range_low') if 'range_low' in row else row.get('reference_range', {}).get('low')
    if field == 'reference_range.high':
        return row.get('range_high') if 'range_high' in row else row.get('reference_range', {}).get('high')
    return row.get(field)


def equivalent(expected, actual) -> bool:
    if isinstance(expected, (int, float)) and not isinstance(expected, bool):
        return isinstance(actual, (int, float)) and abs(float(expected) - float(actual)) <= 1e-6
    return expected == actual


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument('--gateway-url', help='Optional real gateway base URL; otherwise deterministic local mock LLM is used.')
    parser.add_argument('--output', type=Path, help='Optional report path; defaults to a separate gateway report when --gateway-url is set.')
    args = parser.parse_args()
    if args.output is None:
        args.output = (ROOT / 'docs' / 'marwan' / 'ACCURACY_REPORT.gateway.md') if args.gateway_url else DEFAULT_REPORT

    provenance = ('real gateway / configured model (Ollama-backed only if configured there)' if args.gateway_url
                  else 'OCR service + mock LLM; this measures the plumbing, not model quality')
    report = [
        '# Synthetic lab extraction accuracy report',
        '',
        f'**Provenance: extraction produced by: {provenance}.**',
        '',
        'This is an engineering comparison against synthetic source-report ground truth, not a clinical quality assessment. '
        'The mock LLM is deterministic and is not a measurement of a production model. OCR output and all mismatches are reported as observed; no values are corrected for scoring.',
        '',
    ]
    if shutil.which('tesseract') is None:
        reason = 'Tesseract executable is unavailable; OCR-dependent fixture evaluation was skipped (no accuracy numbers were fabricated).'
        report += [f'**SKIPPED:** {reason}', '']
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text('\n'.join(report), encoding='utf-8')
        print('SKIP accuracy evaluation: Tesseract executable is unavailable; report written without accuracy numbers.')
        return 0

    try:
        import pytesseract
        from ocr_app import extract_document_text
        from logic_service import dispatch as logic_dispatch
    except ImportError as exc:
        reason = f'OCR/logic dependency unavailable ({exc.__class__.__name__}); fixture evaluation skipped.'
        report += [f'**SKIPPED:** {reason}', '']
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text('\n'.join(report), encoding='utf-8')
        print(f'SKIP accuracy evaluation: {reason}')
        return 0

    try:
        langs = subprocess.run(['tesseract', '--list-langs'], capture_output=True, text=True, check=True).stdout
        language = 'eng+ara' if '\nara\n' in f'\n{langs}\n' else 'eng'
    except (OSError, subprocess.CalledProcessError):
        language = 'eng'

    manifest = json.loads((FIXTURES / 'synthetic_fixture_manifest.json').read_text(encoding='utf-8'))
    fields = ['test_name', 'canonical_test_key', 'value_text', 'value_number', 'unit',
              'reference_range.low', 'reference_range.high', 'reference_range.text', 'source_page', 'source_excerpt']
    totals = defaultdict(lambda: [0, 0])
    mismatches = []
    fixture_summaries = []
    skipped = []

    for entry in manifest['files']:
        path = FIXTURES / entry['file']
        ground_truth_path = FIXTURES / entry['ground_truth'] if (FIXTURES / entry['ground_truth']).exists() else ROOT / 'scripts' / 'ocr-fixtures' / entry['ground_truth']
        expected_doc = json.loads(ground_truth_path.read_text(encoding='utf-8'))
        content_type = mimetypes.guess_type(path.name)[0] or ('application/pdf' if path.suffix.lower() == '.pdf' else 'application/octet-stream')
        try:
            text, page_count = extract_document_text(path.read_bytes(), content_type, language=language)
            output = llm_output(text, args.gateway_url)
            candidates = output.get('results')
            if not isinstance(candidates, list):
                raise RuntimeError('LLM output did not contain a results list')
            status, parsed = logic_dispatch('/parse/lab-results', {'source_text': text, 'results': candidates})
            if status != 200:
                raise RuntimeError('Logic service rejected the extraction payload')
            actual_rows = parsed.get('results', [])
        except Exception as exc:
            skipped.append((entry['file'], exc.__class__.__name__))
            continue

        expected_rows = expected_doc.get('tests', [])
        used = set()
        matched = 0
        for expected in expected_rows:
            candidate_index = next((i for i, row in enumerate(actual_rows)
                                    if i not in used and row.get('test_name', '').casefold() == expected.get('test_name', '').casefold()), None)
            if candidate_index is None:
                candidate_index = next((i for i, row in enumerate(actual_rows)
                                        if i not in used and row.get('canonical_test_key') == expected.get('canonical_test_key')), None)
            actual = actual_rows[candidate_index] if candidate_index is not None else {}
            if candidate_index is not None:
                used.add(candidate_index)
                matched += 1
            for field in fields:
                expected_value = field_value(expected, field)
                actual_value = field_value(actual, field) if candidate_index is not None else None
                totals[field][1] += 1
                if candidate_index is not None and equivalent(expected_value, actual_value):
                    totals[field][0] += 1
                else:
                    mismatches.append((entry['file'], expected.get('test_name', '[unnamed]'), field, expected_value, actual_value if candidate_index is not None else '[missing test]'))
        extras = [row for i, row in enumerate(actual_rows) if i not in used]
        fixture_summaries.append((entry['file'], len(expected_rows), len(actual_rows), matched, page_count, extras))
        for extra in extras:
            mismatches.append((entry['file'], extra.get('test_name', '[unnamed]'), 'unexpected_extraction', '[none]', extra.get('value_text')))

    report += ['## Fixture results', '', '| Fixture | GT tests | Extracted | Matched | OCR pages |', '|---|---:|---:|---:|---:|']
    for filename, gt_count, extracted_count, matched, pages, _extras in fixture_summaries:
        report.append(f'| `{filename}` | {gt_count} | {extracted_count} | {matched} | {pages} |')
    report += ['', '## Field-level exact accuracy', '', '| Field | Correct / total | Accuracy |', '|---|---:|---:|']
    for field in fields:
        correct, total = totals[field]
        percent = (100 * correct / total) if total else 0
        report.append(f'| `{field}` | {correct} / {total} | {percent:.1f}% |')
    report += ['', '## Every mismatch', '', '| Fixture | Test | Field | Expected | Extracted |', '|---|---|---|---|---|']
    if mismatches:
        for filename, test_name, field, expected, actual in mismatches:
            report.append(f'| `{filename}` | {test_name} | `{field}` | {json.dumps(expected, ensure_ascii=False)} | {json.dumps(actual, ensure_ascii=False)} |')
    else:
        report.append('| — | — | — | — | — |')
    if skipped:
        report += ['', '## Skipped fixtures', '']
        for filename, reason in skipped:
            report.append(f'- `{filename}`: skipped ({reason})')
    report += ['', '## Interpretation', '',
               '- This evaluates local OCR, the deterministic mock LLM adapter (or explicitly selected gateway), and the pure parse/validation service against synthetic reports.',
               '- The mock LLM is a deterministic fixture parser, not a learned model. These numbers measure pipeline wiring and OCR sensitivity only; they do not estimate Ollama or clinical extraction quality.',
               '- OCR spelling, punctuation, unit and source-excerpt differences remain visible as mismatches. Qualitative results may be marked uncertain by the review rules even when the text is captured.', '']

    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text('\n'.join(report), encoding='utf-8')
    total_fields = sum(v[1] for v in totals.values())
    total_correct = sum(v[0] for v in totals.values())
    print(f'Accuracy evaluation provenance: {provenance}')
    print(f'Fixtures evaluated: {len(fixture_summaries)}; skipped: {len(skipped)}; field comparisons: {total_fields}; exact matches: {total_correct}; mismatches: {len(mismatches)}')
    for filename, gt_count, extracted_count, matched, pages, _extras in fixture_summaries:
        print(f'  {filename}: GT={gt_count}, extracted={extracted_count}, matched={matched}, OCR pages={pages}')
    for filename, reason in skipped:
        print(f'  SKIP {filename}: {reason}')
    print(f'Report written: {args.output.relative_to(ROOT) if args.output.is_relative_to(ROOT) else args.output}')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
