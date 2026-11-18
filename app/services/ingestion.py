"""Document text extraction and chunking (Nourhan, N2/N6 pipeline).

PDF -> one text block per page (so every chunk knows its page number).
DOCX / TXT -> one block (page = None).
"""
from __future__ import annotations

import io
import re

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
    for page, text in pages:
        for chunk in chunk_text(text):
            out.append((page, chunk))
    return out
