import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FIXTURES = ROOT / 'n8n' / 'fixtures'


def test_generated_fixture_manifest_contains_required_pdf_and_image_formats():
    manifest = json.loads((FIXTURES / 'synthetic_fixture_manifest.json').read_text(encoding='utf-8'))
    entries = manifest['files']
    pdfs = [entry for entry in entries if entry['file'].endswith('.pdf')]
    images = [entry for entry in entries if entry['file'].endswith(('.png', '.jpg', '.jpeg'))]
    selectable = [entry for entry in pdfs if entry['mode'].startswith('selectable_pdf')]
    assert len(selectable) >= 3
    assert len(images) >= 3
    assert any(entry['mode'] == 'scanned_pdf' for entry in pdfs)
    assert any('bilingual' in entry['mode'] for entry in entries)
    assert any('qualitative' in entry['mode'] or 'special' in entry['ground_truth'] for entry in entries)
    for entry in entries:
        assert (FIXTURES / entry['file']).is_file()


def test_fixture_file_signatures_are_real_pdf_png_and_jpeg():
    assert (FIXTURES / 'synthetic-cbc-selectable.pdf').read_bytes().startswith(b'%PDF-')
    assert (FIXTURES / 'synthetic-cbc-scanned.pdf').read_bytes().startswith(b'%PDF-')
    assert (FIXTURES / 'synthetic-cbc-scan.png').read_bytes().startswith(b'\x89PNG\r\n\x1a\n')
    assert (FIXTURES / 'synthetic-qualitative-report.jpg').read_bytes().startswith(b'\xff\xd8\xff')


def test_three_pdfs_have_selectable_text_and_scanned_pdf_does_not():
    import shutil
    import subprocess
    import pytest

    if shutil.which('pdftotext') is None:
        pytest.skip('pdftotext is unavailable; PDF text-selectability check skipped')
    selectable_names = [
        'synthetic-cbc-selectable.pdf',
        'synthetic-chemistry-selectable.pdf',
        'synthetic-bilingual-selectable.pdf',
    ]
    for name in selectable_names:
        result = subprocess.run(['pdftotext', str(FIXTURES / name), '-'], capture_output=True, text=True, check=True)
        assert result.stdout.strip()
    scanned = subprocess.run(['pdftotext', str(FIXTURES / 'synthetic-cbc-scanned.pdf'), '-'], capture_output=True, text=True, check=True)
    assert not scanned.stdout.strip()
