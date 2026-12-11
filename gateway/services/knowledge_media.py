"""Multimedia generation for Patient Education (SVG illustrated card + WAV audio).

Persists both SVG cards and TTS WAV files via gateway/clients/storage_client.py
(Supabase Storage in production, local file_store in dev/test) rather than
ephemeral local disk.
"""
from __future__ import annotations

import asyncio
import logging
import os
import re
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor, wait as wait_futures
from typing import Any, Dict, List, Optional
from xml.sax.saxutils import escape

from clients import storage_client
from clients import tts_engine
from core.errors import AppError
from database import get_db_cursor
from repositories.store import _use_postgres
from services import knowledge_service as ks

log = logging.getLogger("medassist.knowledge.media")

W, H = 1200, 675
FONT = "'Segoe UI', 'Noto Naskh Arabic', 'Noto Sans Arabic', Tahoma, Arial, sans-serif"
FOOTER = {
    "en": "Educational summary, not medical advice. Ask your doctor about your own situation.",
    "ar": "ملخص تثقيفي وليس نصيحة طبية. اسأل طبيبك عن حالتك الخاصة.",
}
PALETTE = ["#0f766e", "#1d4ed8", "#9333ea"]


def _env_bool(name: str, default: bool) -> bool:
    raw = os.getenv(name, "").strip().lower()
    if not raw:
        return default
    return raw in ("1", "true", "yes", "on")


def _run_async(coro):
    try:
        asyncio.get_running_loop()
    except RuntimeError:
        return asyncio.run(coro)
    with ThreadPoolExecutor(max_workers=1) as pool:
        return pool.submit(lambda: asyncio.run(coro)).result()


def _media_public_url(uploaded: Dict[str, str], kind: str, filename: str) -> str:
    """Use Supabase public URL in cloud, or public-read /api/knowledge/media/{kind}/{filename} locally."""
    if uploaded.get("storage_backend") == "supabase":
        return uploaded["public_url"]
    from core.settings import load_settings

    gateway_base = (load_settings().gateway_base_url or "http://localhost:8000").rstrip("/")
    return f"{gateway_base}/api/knowledge/media/{kind}/{filename}"


def wrap(text: str, max_chars: int, max_lines: int) -> List[str]:
    words, lines, cur = (text or "").split(), [], ""
    for w in words:
        cand = f"{cur} {w}".strip()
        if len(cand) <= max_chars or not cur:
            cur = cand
        else:
            lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    if len(lines) > max_lines:
        lines = lines[:max_lines]
        lines[-1] = lines[-1][: max(1, max_chars - 1)].rstrip() + "…"
    return lines


def derive_key_points(text: str, n: int = 3) -> List[str]:
    sents = [s.strip() for s in re.split(r"(?<=[.!?؟])\s+", text or "") if len(s.strip()) > 12]
    body = [
        s
        for s in sents
        if not re.search(r"\b(ask your doctor|talk to your doctor|your doctor)\b|اسأل طبيبك|طبيبك", s, re.I)
    ]
    return (body or sents)[:n]


def render_card(
    *,
    title: str,
    key_points: List[str],
    caption: str,
    alt_text: str,
    language: str,
    source_line: str = "",
) -> str:
    rtl = language == "ar"
    anchor, x_text, x_badge = ("start", W - 150, W - 90) if rtl else ("start", 150, 90)
    direction = 'direction="rtl" unicode-bidi="embed"' if rtl else ""
    title_lines = wrap(title, 40, 2)
    points = [p for p in (key_points or []) if p and p.strip()][:3] or [caption]
    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" role="img" '
        f'aria-labelledby="t d" lang="{language}">',
        f'<title id="t">{escape(title)}</title><desc id="d">{escape(alt_text or caption)}</desc>',
        f'<rect width="{W}" height="{H}" fill="#f0fdfa"/>',
        f'<rect width="{W}" height="150" fill="#0f766e"/>',
        f'<rect y="150" width="{W}" height="6" fill="#14b8a6"/>',
    ]
    ty = 92 if len(title_lines) == 1 else 66
    for i, line in enumerate(title_lines):
        parts.append(
            f'<text x="{W - 60 if rtl else 60}" y="{ty + i * 52}" font-family="{FONT}" font-size="44" '
            f'font-weight="700" fill="#ffffff" text-anchor="{anchor}" {direction}>{escape(line)}</text>'
        )
    y = 190
    row_h = 130 if len(points) == 3 else 150
    for idx, point in enumerate(points):
        lines = wrap(point, 46, 3)
        color = PALETTE[idx % 3]
        parts.append(
            f'<rect x="40" y="{y}" width="{W - 80}" height="{row_h - 16}" rx="18" fill="#ffffff" stroke="#99f6e4" stroke-width="2"/>'
        )
        parts.append(f'<circle cx="{x_badge}" cy="{y + (row_h - 16) / 2}" r="30" fill="{color}"/>')
        parts.append(
            f'<text x="{x_badge}" y="{y + (row_h - 16) / 2 + 13}" font-family="{FONT}" font-size="36" font-weight="700" '
            f'fill="#ffffff" text-anchor="middle">{idx + 1}</text>'
        )
        block = len(lines) * 36
        start = y + (row_h - 16) / 2 - block / 2 + 28
        for j, line in enumerate(lines):
            parts.append(
                f'<text x="{x_text}" y="{start + j * 36}" font-family="{FONT}" font-size="30" fill="#134e4a" '
                f'text-anchor="{anchor}" {direction}>{escape(line)}</text>'
            )
        y += row_h
    foot = FOOTER.get(language, FOOTER["en"])
    parts.append(
        f'<text x="{W - 40 if rtl else 40}" y="{H - 40}" font-family="{FONT}" font-size="20" fill="#475569" '
        f'text-anchor="{anchor}" {direction}>{escape(wrap(foot, 95, 1)[0])}</text>'
    )
    if source_line:
        parts.append(
            f'<text x="{W - 40 if rtl else 40}" y="{H - 14}" font-family="{FONT}" font-size="18" fill="#64748b" '
            f'text-anchor="{anchor}" {direction}>{escape(wrap(source_line, 110, 1)[0])}</text>'
        )
    parts.append("</svg>")
    return "".join(parts)


def _get_education_row(content_id: str) -> Optional[Dict[str, Any]]:
    if _use_postgres():
        with get_db_cursor() as cur:
            cur.execute("SELECT * FROM education_content WHERE content_id = %s", (content_id,))
            row = cur.fetchone()
            return dict(row) if row else None
    with ks._MEM_LOCK:
        edu = ks._KNOWLEDGE_MEM_STORE.get("education", {}).get(content_id)
        return dict(edu) if edu else None


def _source_line(content_id: str) -> str:
    if _use_postgres():
        with get_db_cursor() as cur:
            cur.execute(
                """
                SELECT d.title, d.organization, d.year
                  FROM education_sources s
                  JOIN knowledge_documents d ON d.document_id = s.document_id
                 WHERE s.content_id = %s
                 ORDER BY s.position, s.source_id
                 LIMIT 1
                """,
                (content_id,),
            )
            row = cur.fetchone()
    else:
        with ks._MEM_LOCK:
            srcs = [s for s in ks._KNOWLEDGE_MEM_STORE["education_sources"] if s.get("content_id") == content_id]
            row = None
            if srcs:
                doc = ks._KNOWLEDGE_MEM_STORE["documents"].get(srcs[0]["document_id"])
                if doc:
                    row = {"title": doc["title"], "organization": doc.get("organization"), "year": doc.get("year")}
    if not row:
        return ""
    bits = [b for b in (row.get("organization"), str(row["year"]) if row.get("year") else None) if b]
    return f"Source: {row['title']}" + (f" ({', '.join(bits)})" if bits else "")


_MEDIA_STATUS_LOCK = threading.Lock()
_MEDIA_STATUS: Dict[str, Dict[str, Any]] = {}


def _set_media_status(content_id: str, **updates: Any) -> None:
    with _MEDIA_STATUS_LOCK:
        entry = _MEDIA_STATUS.setdefault(content_id, {"audio_status": None, "media_error": None})
        entry.update(updates)


def get_media_status(content_id: str) -> Dict[str, Any]:
    with _MEDIA_STATUS_LOCK:
        entry = _MEDIA_STATUS.get(content_id)
        return dict(entry) if entry else {"audio_status": None, "media_error": None}


def _build_image_checked(content_id: str) -> Tuple[Optional[str], Optional[str]]:
    c = _get_education_row(content_id)
    if not c:
        return None, "image_failed: content item not found"
    try:
        points = c.get("key_points") or derive_key_points(c["text"])
        svg = render_card(
            title=c["title"],
            key_points=points,
            caption=c.get("caption") or c["title"],
            alt_text=c.get("image_alt_text") or c.get("caption") or c["title"],
            language=c["language"],
            source_line=_source_line(content_id),
        )
        filename = f"{content_id}_{uuid.uuid4().hex[:8]}.svg"
        uploaded = _run_async(
            storage_client.upload_object(f"knowledge/images/{filename}", svg.encode("utf-8"), "image/svg+xml")
        )
        url = _media_public_url(uploaded, "images", filename)
        caption = c.get("caption") or c["title"]
        alt = c.get("image_alt_text") or caption

        if _use_postgres():
            with get_db_cursor() as cur:
                cur.execute(
                    """
                    UPDATE education_content
                       SET image_url = %s, caption = %s, image_alt_text = %s
                     WHERE content_id = %s
                    """,
                    (url, caption, alt, content_id),
                )
        else:
            with ks._MEM_LOCK:
                edu = ks._KNOWLEDGE_MEM_STORE["education"].get(content_id)
                if edu is not None:
                    edu["image_url"] = url
                    edu["caption"] = caption
                    edu["image_alt_text"] = alt
        return url, None
    except AppError as exc:
        log.warning("Image generation failed for %s (%s: %s)", content_id, exc.code, exc.error)
        return None, f"image_failed: {exc.error}"
    except Exception as exc:
        log.exception("Image generation failed for %s", content_id)
        return None, f"image_failed: {exc.__class__.__name__}: {str(exc)[:160]}"


def build_image(content_id: str) -> Optional[str]:
    url, _ = _build_image_checked(content_id)
    return url


def _build_audio_checked(content_id: str) -> Tuple[Optional[str], Optional[str]]:
    c = _get_education_row(content_id)
    if not c or not c.get("audio_transcript"):
        return None, "audio_unavailable: missing audio_transcript"
    if not _env_bool("TTS_ENABLED", True):
        return None, "audio_unavailable: TTS_ENABLED is false"

    try:
        tts_res = tts_engine.synthesize_speech(
            text=c["audio_transcript"],
            language=c["language"],
            voice=None,
            speed=1.0,
            persist_remote=False,
        )
    except AppError as exc:
        log.warning("TTS skipped for %s (%s: %s)", content_id, exc.code, exc.error)
        return None, f"audio_unavailable: {exc.error}"
    except Exception as exc:
        log.exception("Audio synthesis failed for %s", content_id)
        return None, f"audio_failed: {exc.__class__.__name__}: {str(exc)[:160]}"

    local_name = os.path.basename(tts_res["audio_url"])
    local_path = os.path.join(tts_engine.AUDIO_STORE_DIR, local_name)
    if not os.path.exists(local_path):
        return None, "audio_failed: synthesized WAV file missing on disk"
    with open(local_path, "rb") as fh:
        wav_bytes = fh.read()
    try:
        os.remove(local_path)
    except OSError:
        pass

    try:
        filename = f"{content_id}_{uuid.uuid4().hex[:8]}.wav"
        uploaded = _run_async(
            storage_client.upload_object(f"knowledge/audio/{filename}", wav_bytes, "audio/wav")
        )
        url = _media_public_url(uploaded, "audio", filename)

        if _use_postgres():
            with get_db_cursor() as cur:
                cur.execute("UPDATE education_content SET audio_url = %s WHERE content_id = %s", (url, content_id))
        else:
            with ks._MEM_LOCK:
                edu = ks._KNOWLEDGE_MEM_STORE["education"].get(content_id)
                if edu is not None:
                    edu["audio_url"] = url
        return url, None
    except AppError as exc:
        log.warning("Audio storage upload failed for %s (%s: %s)", content_id, exc.code, exc.error)
        return None, f"audio_failed: {exc.error}"
    except Exception as exc:
        log.exception("Audio upload failed for %s", content_id)
        return None, f"audio_failed: {exc.__class__.__name__}: {str(exc)[:160]}"


def build_audio(content_id: str) -> Optional[str]:
    url, _ = _build_audio_checked(content_id)
    return url


def generate_for(content_id: str, *, image: Optional[bool] = None, audio: Optional[bool] = None) -> Dict[str, Any]:
    want_image = _env_bool("EDUCATION_GENERATE_IMAGE", True) if image is None else image
    want_audio = _env_bool("EDUCATION_GENERATE_AUDIO", True) if audio is None else audio
    warnings: List[str] = []
    image_url: Optional[str] = None
    audio_url: Optional[str] = None

    if want_image:
        image_url, img_warn = _build_image_checked(content_id)
        if img_warn:
            warnings.append(img_warn)
    if want_audio:
        _set_media_status(content_id, audio_status="generating", media_error=None)
        audio_url, aud_warn = _build_audio_checked(content_id)
        if aud_warn:
            warnings.append(aud_warn)
            _set_media_status(content_id, audio_status="failed", media_error=aud_warn)
        else:
            _set_media_status(content_id, audio_status="ready", media_error=None)

    row = _get_education_row(content_id)
    return {
        "image_url": row["image_url"] if row else image_url,
        "audio_url": row["audio_url"] if row else audio_url,
        "warnings": warnings,
    }


_AUDIO_BG_POOL = ThreadPoolExecutor(max_workers=4, thread_name_prefix="edu_audio_bg")


def _audio_sync_wait_seconds() -> float:
    raw = os.getenv("EDUCATION_MEDIA_SYNC_WAIT_SECONDS", "").strip()
    if not raw:
        return 12.0
    try:
        return max(0.0, float(raw))
    except ValueError:
        return 12.0


def generate_many(content_ids: List[str], *, audio_wait_seconds: Optional[float] = None) -> Dict[str, Dict[str, Any]]:
    """Generate SVG cards immediately and wait briefly for audio before letting slow TTS finish in background."""
    if not content_ids:
        return {}

    want_image = _env_bool("EDUCATION_GENERATE_IMAGE", True)
    want_audio = _env_bool("EDUCATION_GENERATE_AUDIO", True)
    wait_budget = _audio_sync_wait_seconds() if audio_wait_seconds is None else max(0.0, audio_wait_seconds)

    out: Dict[str, Dict[str, Any]] = {
        cid: {"image_url": None, "audio_url": None, "warnings": []}
        for cid in content_ids
    }

    if want_image:
        with ThreadPoolExecutor(max_workers=min(4, len(content_ids)), thread_name_prefix="edu_img") as pool:
            for cid, (img_url, warn) in zip(content_ids, pool.map(_build_image_checked, content_ids)):
                out[cid]["image_url"] = img_url
                if warn:
                    out[cid]["warnings"].append(warn)
                    _set_media_status(cid, media_error=warn)

    if want_audio:
        def _aud(cid: str):
            _set_media_status(cid, audio_status="generating", media_error=None)
            url, warn = _build_audio_checked(cid)
            if warn:
                _set_media_status(cid, audio_status="failed", media_error=warn)
            else:
                _set_media_status(cid, audio_status="ready", media_error=None)
            return url, warn

        futures = {cid: _AUDIO_BG_POOL.submit(_aud, cid) for cid in content_ids}
        done, not_done = wait_futures(futures.values(), timeout=wait_budget)
        for cid, fut in futures.items():
            if fut in done:
                aud_url, warn = fut.result()
                out[cid]["audio_url"] = aud_url
                if warn:
                    out[cid]["warnings"].append(warn)
            elif fut in not_done:
                out[cid]["warnings"].append("audio_pending")

    for cid in content_ids:
        row = _get_education_row(cid)
        if row:
            out[cid]["image_url"] = row.get("image_url") or out[cid]["image_url"]
            out[cid]["audio_url"] = row.get("audio_url") or out[cid]["audio_url"]
    return out
