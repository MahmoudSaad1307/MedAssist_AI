import pytest
from PIL import Image
import io
from app import extract_document_text


def test_rejects_empty_bytes():
    with pytest.raises(ValueError):
        extract_document_text(b"", "image/png")


def test_rejects_non_image_content_type():
    with pytest.raises(ValueError):
        extract_document_text(b"not an image", "text/plain")


def test_rejects_invalid_image_bytes():
    with pytest.raises(Exception):
        extract_document_text(b"not an image", "image/png")
