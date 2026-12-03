"""Document text extraction and chunking (Nourhan, N2/N6 pipeline).

PDF -> one text block per page (so every chunk knows its page number).
DOCX / TXT -> one block (page = None).
"""
from __future__ import annotations

import hashlib
import io
import re
import unicodedata
from collections import Counter

from app.config import settings


class ExtractionError(Exception):
    pass


def extract_pages(data: bytes, ext: str) -> list[tuple[int | None, str]]:
    ext = ext.lower()
    if ext == ".pdf":
        from pypdf import PdfReader
        from pypdf.errors import PdfReadError
        try:
            reader = PdfReader(io.BytesIO(data))
            if reader.is_encrypted:
                try:
                    reader.decrypt("")
                except Exception:
                    raise ExtractionError("PDF is password protected")
            pages = []
            for i, page in enumerate(reader.pages, start=1):
                text = page.extract_text() or ""
                if text.strip():
                    pages.append((i, text))
            return pages
        except PdfReadError:
            raise ExtractionError("PDF could not be read")
    if ext == ".docx":
        from docx import Document
        try:
            doc = Document(io.BytesIO(data))
        except Exception:
            raise ExtractionError("DOCX could not be read")
        parts = [p.text for p in doc.paragraphs if p.text.strip()]
        for table in doc.tables:
            for row in table.rows:
                cells = [c.text.strip() for c in row.cells if c.text.strip()]
                if cells:
                    parts.append(" | ".join(cells))
        return [(None, "\n".join(parts))] if parts else []
    if ext == ".txt":
        encodings = ("utf-16",) if data[:2] in (b"\xff\xfe", b"\xfe\xff") else ("utf-8-sig", "cp1256", "latin-1")
        for enc in encodings:
            try:
                text = data.decode(enc)
                break
            except UnicodeDecodeError:
                continue
        else:  # pragma: no cover
            raise ExtractionError("Text file encoding not recognised")
        return [(None, text)] if text.strip() else []
    raise ExtractionError("Unsupported file type")


def file_sha256(data: bytes) -> str:
    """Fingerprint used to refuse a second upload of the same file."""
    return hashlib.sha256(data).hexdigest()


_LIGATURES = {"\ufb00": "ff", "\ufb01": "fi", "\ufb02": "fl", "\ufb03": "ffi", "\ufb04": "ffl"}
_PAGE_NUMBER = re.compile(r"^\s*(?:page\s*)?[-\u2013\u2014]?\s*\d{1,4}\s*(?:of\s*\d{1,4})?\s*[-\u2013\u2014]?\s*$", re.I)


def clean_text(text: str) -> str:
    """Repair typical PDF extraction damage without changing the wording."""
    text = unicodedata.normalize("NFKC", text) if any(ch in text for ch in _LIGATURES) else text
    for k, v in _LIGATURES.items():
        text = text.replace(k, v)
    text = text.replace("\u00a0", " ").replace("\u200b", "").replace("\u00ad", "")
    text = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", " ", text)
    # "treat-\nment" -> "treatment" (only when the next line starts in lower case)
    text = re.sub(r"(\w)-\n(?=[a-z])", r"\1", text)
    # single line breaks inside a paragraph become spaces; blank lines stay paragraph breaks
    text = re.sub(r"(?<![\n.!?:;؟])\n(?!\n|[-\u2022*\d])", " ", text)
    return text


def _shape(line: str) -> str:
    """A line with a leading/trailing page number removed, so 'WHO 2021 - 4' equals 'WHO 2021 - 5'."""
    return re.sub(r"^\s*\d+\s*|\s*\d+\s*$", "", line.strip())


def strip_repeated_lines(pages: list[tuple[int | None, str]]) -> list[tuple[int | None, str]]:
    """Remove running headers/footers (a short line on most pages) and bare page numbers."""
    if not pages:
        return pages
    counts: Counter[str] = Counter()
    for _, text in pages:
        for line in {ln.strip() for ln in text.splitlines() if ln.strip()}:
            if len(line) <= 90:
                counts[_shape(line)] += 1
    threshold = max(3, int(len(pages) * 0.6))
    out = []
    for page, text in pages:
        keep = []
        for line in text.splitlines():
            stripped = line.strip()
            if stripped and _PAGE_NUMBER.match(stripped):
                continue
            if len(pages) >= 3 and stripped and len(stripped) <= 90 and counts[_shape(stripped)] >= threshold:
                continue
            keep.append(line)
        cleaned = "\n".join(keep)
        if cleaned.strip():
            out.append((page, cleaned))
    return out


def _normalise(text: str) -> str:
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def chunk_text(text: str, size: int | None = None, overlap: int | None = None) -> list[str]:
    """Split on paragraph / sentence boundaries into pieces of about `size` characters."""
    size = size or settings.CHUNK_SIZE_CHARS
    overlap = min(overlap if overlap is not None else settings.CHUNK_OVERLAP_CHARS, size // 3)
    text = _normalise(text)
    if not text:
        return []
    units: list[str] = []
    for para in re.split(r"\n\s*\n", text):
        para = para.strip()
        if not para:
            continue
        if len(para) <= size:
            units.append(para)
            continue
        sentences = re.split(r"(?<=[.!?؟])\s+", para)
        for s in sentences:
            while len(s) > size:
                units.append(s[:size])
                s = s[size - overlap:]
            if s.strip():
                units.append(s.strip())
    chunks: list[str] = []
    current = ""
    for unit in units:
        candidate = f"{current}\n\n{unit}" if current else unit
        if len(candidate) <= size:
            current = candidate
            continue
        if current:
            chunks.append(current)
            tail = current[-overlap:] if overlap else ""
            tail = tail[tail.find(" ") + 1:] if " " in tail else tail
            current = f"{tail} {unit}".strip() if tail and len(tail) + len(unit) + 1 <= size else unit
        else:
            current = unit
    if current:
        chunks.append(current)
    return chunks


def chunk_pages(pages: list[tuple[int | None, str]]) -> list[tuple[int | None, str]]:
    out: list[tuple[int | None, str]] = []
    for page, text in strip_repeated_lines(pages):
        for chunk in chunk_text(clean_text(text)):
            out.append((page, chunk))
    return out
