import shutil
import pytest

pytest.importorskip("fastapi", reason="OCR tests skipped: install n8n/requirements-dev.txt (FastAPI missing)")
pytest.importorskip("PIL", reason="OCR tests skipped: install n8n/requirements-dev.txt (Pillow missing)")
pytest.importorskip("pytesseract", reason="OCR tests skipped: install n8n/requirements-dev.txt (pytesseract missing)")
pytest.importorskip("pdf2image", reason="OCR tests skipped: install n8n/requirements-dev.txt (pdf2image missing)")
pytest.importorskip("multipart", reason="OCR tests skipped: install n8n/requirements-dev.txt (python-multipart missing)")
if shutil.which("tesseract") is None:
    pytest.skip("OCR tests skipped: Tesseract executable is not installed", allow_module_level=True)

from PIL import Image
from ocr_app import extract_document_text


def test_rejects_empty_bytes():
    with pytest.raises(ValueError):
        extract_document_text(b"", "image/png")


def test_rejects_non_image_content_type():
    with pytest.raises(ValueError):
        extract_document_text(b"not an image", "text/plain")


def test_rejects_invalid_image_bytes():
    with pytest.raises(Exception):
        extract_document_text(b"not an image", "image/png")
