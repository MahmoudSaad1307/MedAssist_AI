"""Local file storage. Replaces the gateway's file store for local development.

Layout (served without auth at /files, synthetic data only):
    storage/uploads/<id>_<name>   -> {PUBLIC_BASE_URL}/files/uploads/<id>_<name>
    storage/audio/<id>.wav        -> {PUBLIC_BASE_URL}/files/audio/<id>.wav
"""
from __future__ import annotations

import re
import uuid
from pathlib import Path
from urllib.parse import unquote, urlparse

import httpx

from app.config import settings

ALLOWED_DOC_EXT = {".pdf", ".docx", ".txt"}
ALLOWED_AUDIO_EXT = {".wav", ".mp3", ".m4a", ".ogg", ".webm", ".flac", ".mp4", ".mpeg", ".mpga"}


class FileFetchError(Exception):
    pass


def storage_root() -> Path:
    root = settings.storage_path
    (root / "uploads").mkdir(parents=True, exist_ok=True)
    (root / "audio").mkdir(parents=True, exist_ok=True)
    (root / "images").mkdir(parents=True, exist_ok=True)
    return root


def safe_name(name: str) -> str:
    name = Path(name or "file").name
    name = re.sub(r"[^A-Za-z0-9._-]+", "_", name).strip("._") or "file"
    return name[:120]


def save_upload(data: bytes, original_name: str) -> tuple[str, Path]:
    fname = f"{uuid.uuid4().hex[:12]}_{safe_name(original_name)}"
    path = storage_root() / "uploads" / fname
    path.write_bytes(data)
    return public_url(f"uploads/{fname}"), path


def save_audio(data: bytes, ext: str = ".wav") -> tuple[str, Path]:
    fname = f"{uuid.uuid4().hex}{ext}"
    path = storage_root() / "audio" / fname
    path.write_bytes(data)
    return public_url(f"audio/{fname}"), path


def save_image(data: bytes, ext: str = ".svg") -> tuple[str, Path]:
    fname = f"{uuid.uuid4().hex}{ext}"
    path = storage_root() / "images" / fname
    path.write_bytes(data)
    return public_url(f"images/{fname}"), path


def delete_generated(url: str | None) -> None:
    """Remove an old generated image/audio file (only inside storage/images or storage/audio)."""
    path = local_path_for(url) if url else None
    if path and path.parent.name in ("images", "audio"):
        try:
            path.unlink()
        except OSError:
            pass


def public_url(relative: str) -> str:
    return f"{settings.PUBLIC_BASE_URL.rstrip('/')}/files/{relative}"


def local_path_for(url: str) -> Path | None:
    """If the URL points at /files/... and that file exists here, return its path.

    This also makes contract examples such as http://gateway:8000/files/example_guideline.pdf
    work locally: put the file in storage/uploads/ (or storage/) and it is found.
    """
    try:
        path = unquote(urlparse(url).path)
    except ValueError:
        return None
    if not path.startswith("/files/"):
        return None
    rel = path[len("/files/"):]
    root = storage_root().resolve()
    for candidate in (root / rel, root / "uploads" / rel):
        try:
            resolved = candidate.resolve()
        except OSError:
            continue
        if root in resolved.parents and resolved.is_file():
            return resolved
    return None


def file_extension(url_or_name: str | None) -> str:
    if not url_or_name:
        return ""
    path = urlparse(url_or_name).path if "://" in url_or_name else url_or_name
    return Path(unquote(path)).suffix.lower()


def file_exists(url: str) -> bool:
    """Quick reachability check used before answering 202 (FILE_NOT_FOUND must be synchronous)."""
    if local_path_for(url):
        return True
    if not url.lower().startswith(("http://", "https://")):
        return False
    try:
        with httpx.Client(timeout=10, follow_redirects=True) as client:
            r = client.head(url)
            if r.status_code == 405:  # some servers do not allow HEAD
                r = client.get(url, headers={"Range": "bytes=0-0"})
            return r.status_code < 400
    except httpx.HTTPError:
        return False


def read_bytes(url: str, max_mb: int | None = None) -> bytes:
    max_bytes = (max_mb or settings.MAX_UPLOAD_MB) * 1024 * 1024
    local = local_path_for(url)
    if local:
        if local.stat().st_size > max_bytes:
            raise FileFetchError("File is too large")
        return local.read_bytes()
    if not url.lower().startswith(("http://", "https://")):
        raise FileFetchError("Unsupported URL")
    try:
        with httpx.Client(timeout=60, follow_redirects=True) as client:
            r = client.get(url)
    except httpx.HTTPError as exc:
        raise FileFetchError(f"Download failed ({exc.__class__.__name__})")
    if r.status_code >= 400:
        raise FileFetchError(f"Download failed (HTTP {r.status_code})")
    if len(r.content) > max_bytes:
        raise FileFetchError("File is too large")
    return r.content
