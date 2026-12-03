"""Multimedia for educational content: an illustrated card (SVG image) and a spoken version (WAV).

* Image: drawn here from the item's own title and key points, so it needs no image service, never
  shows anything that is not in the approved text, and renders Arabic correctly in any browser
  (right-to-left, text shaping is done by the browser). Served from /files/images/<id>.svg.
* Audio: Groq Orpheus reads `audio_transcript` aloud. The transcript IS the text that is sent
  (rule 2.7), so it is always stored with the audio.

Both are best effort: if TTS is down the item still has image, caption, alt text and transcript, and
POST /api/education/{id}/media can be called later to create the missing audio.
"""
from __future__ import annotations

import logging
import re
from concurrent.futures import ThreadPoolExecutor
from xml.sax.saxutils import escape

from app import db
from app.config import settings
from app.providers import tts
from app.storage import delete_generated, save_image

log = logging.getLogger("medassist.media")

W, H = 1200, 675
FONT = "'Segoe UI', 'Noto Naskh Arabic', 'Noto Sans Arabic', Tahoma, Arial, sans-serif"
FOOTER = {"en": "Educational summary, not medical advice. Ask your doctor about your own situation.",
          "ar": "ملخص تثقيفي وليس نصيحة طبية. اسأل طبيبك عن حالتك الخاصة."}
PALETTE = ["#0f766e", "#1d4ed8", "#9333ea"]


def wrap(text: str, max_chars: int, max_lines: int) -> list[str]:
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
        lines[-1] = lines[-1][:max(1, max_chars - 1)].rstrip() + "…"
    return lines


def derive_key_points(text: str, n: int = 3) -> list[str]:
    """Fallback key points: the first sentences of the text, skipping the closing 'ask your doctor' one."""
    sents = [s.strip() for s in re.split(r"(?<=[.!?؟])\s+", text or "") if len(s.strip()) > 12]
    body = [s for s in sents if not re.search(r"\b(ask your doctor|talk to your doctor|your doctor)\b|اسأل طبيبك|طبيبك", s, re.I)]
    return (body or sents)[:n]


def render_card(*, title: str, key_points: list[str], caption: str, alt_text: str, language: str,
                source_line: str = "") -> str:
    """Return the SVG text of the card. All text is XML-escaped."""
    rtl = language == "ar"
    # In SVG, text-anchor "start" follows the text direction, so it is already the RIGHT edge for Arabic.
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
        parts.append(f'<text x="{W - 60 if rtl else 60}" y="{ty + i * 52}" font-family="{FONT}" font-size="44" '
                     f'font-weight="700" fill="#ffffff" text-anchor="{anchor}" {direction}>{escape(line)}</text>')
    y = 190
    row_h = 130 if len(points) == 3 else 150
    for idx, point in enumerate(points):
        lines = wrap(point, 46, 3)
        color = PALETTE[idx % 3]
        parts.append(f'<rect x="40" y="{y}" width="{W - 80}" height="{row_h - 16}" rx="18" fill="#ffffff" stroke="#99f6e4" stroke-width="2"/>')
        parts.append(f'<circle cx="{x_badge}" cy="{y + (row_h - 16) / 2}" r="30" fill="{color}"/>')
        parts.append(f'<text x="{x_badge}" y="{y + (row_h - 16) / 2 + 13}" font-family="{FONT}" font-size="36" font-weight="700" '
                     f'fill="#ffffff" text-anchor="middle">{idx + 1}</text>')
        block = len(lines) * 36
        start = y + (row_h - 16) / 2 - block / 2 + 28
        for j, line in enumerate(lines):
            parts.append(f'<text x="{x_text}" y="{start + j * 36}" font-family="{FONT}" font-size="30" fill="#134e4a" '
                         f'text-anchor="{anchor}" {direction}>{escape(line)}</text>')
        y += row_h
    foot = FOOTER.get(language, FOOTER["en"])
    parts.append(f'<text x="{W - 40 if rtl else 40}" y="{H - 40}" font-family="{FONT}" font-size="20" fill="#475569" '
                 f'text-anchor="{anchor}" {direction}>{escape(wrap(foot, 95, 1)[0])}</text>')
    if source_line:
        parts.append(f'<text x="{W - 40 if rtl else 40}" y="{H - 14}" font-family="{FONT}" font-size="18" fill="#64748b" '
                     f'text-anchor="{anchor}" {direction}>{escape(wrap(source_line, 110, 1)[0])}</text>')
    parts.append("</svg>")
    return "".join(parts)


def _source_line(content_id: str) -> str:
    row = db.fetch_one("""SELECT d.title, d.organization, d.year FROM education_sources s
                            JOIN knowledge_documents d ON d.document_id = s.document_id
                           WHERE s.content_id = %s ORDER BY s.position, s.source_id LIMIT 1""", (content_id,))
    if not row:
        return ""
    bits = [b for b in (row["organization"], str(row["year"]) if row["year"] else None) if b]
    return f"Source: {row['title']}" + (f" ({', '.join(bits)})" if bits else "")


def build_image(content_id: str) -> str | None:
    """Create (or replace) the card image of one item. Returns the new image_url."""
    c = db.fetch_one("SELECT * FROM education_content WHERE content_id = %s", (content_id,))
    if not c:
        return None
    points = c["key_points"] or derive_key_points(c["text"])
    svg = render_card(title=c["title"], key_points=points, caption=c["caption"] or c["title"],
                      alt_text=c["image_alt_text"] or c["caption"] or c["title"], language=c["language"],
                      source_line=_source_line(content_id))
    url, _ = save_image(svg.encode("utf-8"), ".svg")
    # the table's CHECK needs alt text + caption whenever an image exists
    caption = c["caption"] or c["title"]
    alt = c["image_alt_text"] or caption
    db.fetch_one("""UPDATE education_content SET image_url = %s, caption = %s, image_alt_text = %s
                    WHERE content_id = %s RETURNING content_id""", (url, caption, alt, content_id))
    delete_generated(c["image_url"])
    return url


def build_audio(content_id: str) -> str | None:
    """Read the transcript aloud. Returns the new audio_url or None when TTS is unavailable."""
    c = db.fetch_one("SELECT audio_transcript, language, audio_url FROM education_content WHERE content_id = %s",
                     (content_id,))
    if not c:
        return None
    url = tts.synthesize_or_none(c["audio_transcript"], c["language"], workflow_id="education-generate")
    if url:
        db.fetch_one("UPDATE education_content SET audio_url = %s WHERE content_id = %s RETURNING content_id",
                     (url, content_id))
        delete_generated(c["audio_url"])
    return url


def generate_for(content_id: str, *, image: bool | None = None, audio: bool | None = None) -> dict:
    """Create the image and/or audio of one item. Never raises: returns what exists and any warnings."""
    want_image = settings.EDUCATION_GENERATE_IMAGE if image is None else image
    want_audio = settings.EDUCATION_GENERATE_AUDIO if audio is None else audio
    warnings, image_url, audio_url = [], None, None
    if want_image:
        try:
            image_url = build_image(content_id)
        except Exception:  # noqa: BLE001 - media must never break content creation
            log.exception("Image generation failed for %s", content_id)
            warnings.append("image_failed")
    if want_audio:
        try:
            audio_url = build_audio(content_id)
            if not audio_url:
                warnings.append("audio_unavailable")
        except Exception:  # noqa: BLE001
            log.exception("Audio generation failed for %s", content_id)
            warnings.append("audio_failed")
    row = db.fetch_one("SELECT image_url, audio_url FROM education_content WHERE content_id = %s", (content_id,))
    return {"image_url": row["image_url"] if row else image_url, "audio_url": row["audio_url"] if row else audio_url,
            "warnings": warnings}


def generate_many(content_ids: list[str]) -> dict[str, dict]:
    """Generate media for several items in parallel (one thread per item; TTS dominates the time)."""
    if not content_ids:
        return {}
    with ThreadPoolExecutor(max_workers=min(4, len(content_ids)), thread_name_prefix="media") as pool:
        return dict(zip(content_ids, pool.map(generate_for, content_ids)))
