"""Document text extraction and chunking for Medical Knowledge (N2/N6 pipeline).

PDF -> one text block per page (preserving page number citations).
DOCX / TXT -> one block (page = None).
"""
from __future__ import annotations

import hashlib
import io
import os
import re
import unicodedata
from collections import Counter
from typing import List, Optional, Tuple


class ExtractionError(Exception):
    pass


def _chunk_size_chars() -> int:
    raw = os.getenv("CHUNK_SIZE_CHARS", "").strip()
    return int(raw) if raw.isdigit() and int(raw) > 0 else 2000


def _chunk_overlap_chars() -> int:
    raw = os.getenv("CHUNK_OVERLAP_CHARS", "").strip()
    return int(raw) if raw.isdigit() and int(raw) >= 0 else 200


def extract_pages(data: bytes, ext: str) -> List[Tuple[Optional[int], str]]:
    ext = ext.lower()
    if ext == ".pdf":
        from pypdf import PdfReader
        from pypdf.errors import PdfReadError

        try:
            reader = PdfReader(io.BytesIO(data))
            if reader.is_encrypted:
                try:
                    reader.decrypt("")
                except Exception as exc:
                    raise ExtractionError("PDF is password protected") from exc
            pages: List[Tuple[Optional[int], str]] = []
            for i, page in enumerate(reader.pages, start=1):
                text = page.extract_text() or ""
                if text.strip():
                    pages.append((i, text))
            return pages
        except PdfReadError as exc:
            raise ExtractionError("PDF could not be read") from exc

    if ext == ".docx":
        from docx import Document

        try:
            doc = Document(io.BytesIO(data))
        except Exception as exc:
            raise ExtractionError("DOCX could not be read") from exc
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
        else:
            raise ExtractionError("Text file encoding not recognised")
        return [(None, text)] if text.strip() else []

    raise ExtractionError("Unsupported file type")


def file_sha256(data: bytes) -> str:
    """Fingerprint used to refuse duplicate uploads of identical bytes."""
    return hashlib.sha256(data).hexdigest()


_LIGATURES = {"\ufb00": "ff", "\ufb01": "fi", "\ufb02": "fl", "\ufb03": "ffi", "\ufb04": "ffl"}
_PAGE_NUMBER = re.compile(
    r"^\s*(?:page\s*)?[-\u2013\u2014]?\s*\d{1,4}\s*(?:of\s*\d{1,4})?\s*[-\u2013\u2014]?\s*$",
    re.I,
)


def clean_text(text: str) -> str:
    """Repair typical PDF extraction damage without altering medical wording."""
    text = unicodedata.normalize("NFKC", text) if any(ch in text for ch in _LIGATURES) else text
    for k, v in _LIGATURES.items():
        text = text.replace(k, v)
    text = text.replace("\u00a0", " ").replace("\u200b", "").replace("\u00ad", "")
    text = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", " ", text)
    text = re.sub(r"(\w)-\n(?=[a-z])", r"\1", text)
    text = re.sub(r"(?<![\n.!?:;؟])\n(?!\n|[-\u2022*\d])", " ", text)
    return text


def _shape(line: str) -> str:
    return re.sub(r"^\s*\d+\s*|\s*\d+\s*$", "", line.strip())


def strip_repeated_lines(pages: List[Tuple[Optional[int], str]]) -> List[Tuple[Optional[int], str]]:
    """Remove running headers/footers and bare page numbers."""
    if not pages:
        return pages
    counts: Counter[str] = Counter()
    for _, text in pages:
        for line in {ln.strip() for ln in text.splitlines() if ln.strip()}:
            if len(line) <= 90:
                counts[_shape(line)] += 1
    threshold = max(3, int(len(pages) * 0.6))
    out: List[Tuple[Optional[int], str]] = []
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


def chunk_text(text: str, size: Optional[int] = None, overlap: Optional[int] = None) -> List[str]:
    """Split on paragraph/sentence boundaries into pieces of at most `size` characters."""
    size = size or _chunk_size_chars()
    overlap = min(overlap if overlap is not None else _chunk_overlap_chars(), size // 3)
    text = _normalise(text)
    if not text:
        return []
    units: List[str] = []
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
                s = s[size - overlap :]
            if s.strip():
                units.append(s.strip())
    chunks: List[str] = []
    current = ""
    for unit in units:
        candidate = f"{current}\n\n{unit}" if current else unit
        if len(candidate) <= size:
            current = candidate
            continue
        if current:
            chunks.append(current)
            tail = current[-overlap:] if overlap else ""
            tail = tail[tail.find(" ") + 1 :] if " " in tail else tail
            current = f"{tail} {unit}".strip() if tail and len(tail) + len(unit) + 1 <= size else unit
        else:
            current = unit
    if current:
        chunks.append(current)
    return chunks


def chunk_pages(pages: List[Tuple[Optional[int], str]]) -> List[Tuple[Optional[int], str]]:
    out: List[Tuple[Optional[int], str]] = []
    for page, text in strip_repeated_lines(pages):
        for chunk in chunk_text(clean_text(text)):
            out.append((page, chunk))
    return out
