"""Read text out of an uploaded PDF or image (synthetic documents only).

PDF text is read with pdfplumber (pure Python). OCR (Tesseract + Poppler) is optional and only used
for pages without selectable text and for image uploads. Every optional dependency is imported lazily,
so a gateway without OCR still starts and fails per document with a safe error code.

Error codes raised (never include file content or file names):
    UNSUPPORTED_FILE_TYPE, TOO_MANY_PAGES, PDF_TEXT_UNAVAILABLE, OCR_UNAVAILABLE, NO_TEXT_FOUND
"""
from __future__ import annotations

import io
import os
from dataclasses import dataclass
from typing import List

MIN_PAGE_TEXT_CHARS = 20
MAX_PAGES = 30
MAX_IMAGE_PIXELS = 50_000_000
OCR_DPI = 200


class ExtractionError(Exception):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


@dataclass(frozen=True)
class PageText:
    page_number: int
    text: str
    source: str  # "pdf_text" | "ocr"


def _ocr_langs() -> str:
    return os.getenv("MEDASSIST_OCR_LANGS", "eng+ara")


def ocr_available() -> bool:
    """True only when pytesseract, Pillow and the tesseract binary are all usable."""
    try:
        import pytesseract
        from PIL import Image  # noqa: F401
    except ImportError:
        return False
    try:
        pytesseract.get_tesseract_version()
        return True
    except Exception:
        return False


def _ocr_image(image) -> str:
    import pytesseract

    langs = _ocr_langs()
    try:
        return pytesseract.image_to_string(image, lang=langs)
    except pytesseract.TesseractError:
        # A missing language pack must not fail the whole document: retry with English only.
        if langs != "eng":
            return pytesseract.image_to_string(image, lang="eng")
        raise


def _pdf_page_texts(data: bytes) -> List[str]:
    try:
        import pdfplumber
    except ImportError as exc:
        raise ExtractionError("PDF_TEXT_UNAVAILABLE") from exc
    try:
        with pdfplumber.open(io.BytesIO(data)) as pdf:
            if len(pdf.pages) > MAX_PAGES:
                raise ExtractionError("TOO_MANY_PAGES")
            texts = [(page.extract_text() or "") for page in pdf.pages]
    except ExtractionError:
        raise
    except Exception as exc:
        raise ExtractionError("UNSUPPORTED_FILE_TYPE") from exc
    if not texts:
        raise ExtractionError("UNSUPPORTED_FILE_TYPE")
    return texts


def _ocr_pdf_page(data: bytes, page_number: int) -> str:
    try:
        from pdf2image import convert_from_bytes

        images = convert_from_bytes(data, dpi=OCR_DPI, first_page=page_number, last_page=page_number)
        if not images:
            raise ExtractionError("OCR_UNAVAILABLE")
        return _ocr_image(images[0].convert("RGB"))
    except ExtractionError:
        raise
    except Exception as exc:
        raise ExtractionError("OCR_UNAVAILABLE") from exc


def _extract_pdf(data: bytes) -> List[PageText]:
    texts = _pdf_page_texts(data)
    ocr_ok = None  # decided lazily, only if a page needs OCR
    needs_ocr = False
    pages: List[PageText] = []
    for number, text in enumerate(texts, start=1):
        if len(text.strip()) >= MIN_PAGE_TEXT_CHARS:
            pages.append(PageText(number, text, "pdf_text"))
            continue
        if ocr_ok is None:
            ocr_ok = ocr_available()
        if not ocr_ok:
            needs_ocr = True
            pages.append(PageText(number, "", "pdf_text"))
            continue
        pages.append(PageText(number, _ocr_pdf_page(data, number), "ocr"))
    if not any(page.text.strip() for page in pages):
        raise ExtractionError("OCR_UNAVAILABLE" if needs_ocr else "NO_TEXT_FOUND")
    return pages


def _extract_image(data: bytes) -> List[PageText]:
    try:
        from PIL import Image
    except ImportError as exc:
        raise ExtractionError("OCR_UNAVAILABLE") from exc
    try:
        image = Image.open(io.BytesIO(data))
        image.load()
    except Exception as exc:
        raise ExtractionError("UNSUPPORTED_FILE_TYPE") from exc
    if image.format not in {"PNG", "JPEG"} or image.width * image.height > MAX_IMAGE_PIXELS:
        raise ExtractionError("UNSUPPORTED_FILE_TYPE")
    if not ocr_available():
        raise ExtractionError("OCR_UNAVAILABLE")
    try:
        text = _ocr_image(image.convert("RGB"))
    except Exception as exc:
        raise ExtractionError("OCR_UNAVAILABLE") from exc
    if not text.strip():
        raise ExtractionError("NO_TEXT_FOUND")
    return [PageText(1, text, "ocr")]


def extract_pages(data: bytes, content_type: str) -> List[PageText]:
    """Return one PageText per page. Raises ExtractionError with a safe code on failure."""
    mime = (content_type or "").split(";")[0].strip().lower()
    if mime == "application/pdf":
        return _extract_pdf(data)
    if mime in {"image/png", "image/jpeg"}:
        return _extract_image(data)
    raise ExtractionError("UNSUPPORTED_FILE_TYPE")
