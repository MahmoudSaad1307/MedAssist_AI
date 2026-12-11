"""Patient Education generation & retrieval service (N7–N10 + X2).

Content is generated strictly from retrieved knowledge_chunks (422 NO_SOURCES_FOUND
when none match), saved with review_status='pending', and hidden from patients
until approved by a doctor via S4 (/api/approvals).
"""
from __future__ import annotations

import copy
import logging
import os
import re
import uuid
from typing import Any, Dict, List, Optional, Tuple

from psycopg2.extras import Json

from clients import knowledge_providers as kp
from core.errors import AppError
from core.time import now_cairo_iso
from database import get_db_cursor
from repositories.store import StoreRepository, _use_postgres
from services import knowledge_media as media
from services import knowledge_safety as safety
from services import knowledge_service as ks

log = logging.getLogger("medassist.knowledge.education")

LANG_NAME = {"en": "English", "ar": "Modern Standard Arabic"}
DOCTOR_LINE = {"en": "Ask your doctor about your own situation.", "ar": "اسأل طبيبك عن حالتك الخاصة."}
FIELDS = ("title", "text", "caption", "image_alt_text", "audio_transcript")

CONTENT_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "properties": {
        **{k: {"type": "string"} for k in FIELDS},
        "key_points": {"type": "array", "items": {"type": "string"}},
        "used_chunk_ids": {"type": "array", "items": {"type": "string"}},
    },
    "required": [*FIELDS, "key_points", "used_chunk_ids"],
}

TRANSLATION_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "properties": {
        **{k: {"type": "string"} for k in FIELDS},
        "key_points": {"type": "array", "items": {"type": "string"}},
    },
    "required": [*FIELDS, "key_points"],
}

WRITE_SYSTEM = (
    "You write short patient education material from the numbered source passages ONLY. Do not add any fact "
    "that is not in the passages. Use plain language (about a 6th-8th grade reading level), 120 to 250 words, "
    "short sentences, no diagnosis, no dosing, no treatment instructions; end by suggesting the reader ask "
    "their doctor about their own situation. Also write: a one-sentence caption for a simple illustrative "
    "diagram of the main idea; alt text that describes that diagram for a screen-reader user; "
    "an audio_transcript, which is the same explanation written to be read aloud; and exactly 3 key_points, "
    "each a very short sentence (at most 15 words) that restates a point of the text, for an illustrated card. "
    "List the chunk_ids you used."
)

TRANSLATE_SYSTEM = (
    "You translate patient education material faithfully. Do not add, remove or change any medical "
    "information. Keep it plain and easy to read. Return the same fields, translated (key_points too)."
)


def _env_bool(name: str, default: bool) -> bool:
    raw = os.getenv(name, "").strip().lower()
    if not raw:
        return default
    return raw in ("1", "true", "yes", "on")


def _ensure_mem_edu() -> Dict[str, Any]:
    with ks._MEM_LOCK:
        ks._KNOWLEDGE_MEM_STORE.setdefault("edu_seq", 0)
        ks._KNOWLEDGE_MEM_STORE.setdefault("education", {})
        return ks._KNOWLEDGE_MEM_STORE


def _image_out(r: Dict[str, Any]) -> Optional[Dict[str, str]]:
    if not r.get("image_url"):
        return None
    return {"url": r["image_url"], "alt_text": r["image_alt_text"]}


def _sources_for(content_id: str) -> List[Dict[str, Any]]:
    if _use_postgres():
        with get_db_cursor() as cur:
            cur.execute(
                """
                SELECT s.chunk_id, s.page, s.passage_text, s.position,
                       d.document_id, d.title, d.organization, d.year, d.topic
                  FROM education_sources s
                  JOIN knowledge_documents d ON d.document_id = s.document_id
                 WHERE s.content_id = %s
                 ORDER BY s.position, s.source_id
                """,
                (content_id,),
            )
            return [dict(r) for r in cur.fetchall()]

    with ks._MEM_LOCK:
        rows = [s for s in ks._KNOWLEDGE_MEM_STORE["education_sources"] if s.get("content_id") == content_id]
        rows.sort(key=lambda s: s.get("position", 1))
        out = []
        for s in rows:
            d = ks._KNOWLEDGE_MEM_STORE["documents"].get(s["document_id"], {})
            out.append(
                {
                    "chunk_id": s.get("chunk_id"),
                    "page": s.get("page"),
                    "passage_text": s.get("passage_text", ""),
                    "position": s.get("position", 1),
                    "document_id": s["document_id"],
                    "title": d.get("title", ""),
                    "organization": d.get("organization"),
                    "year": d.get("year"),
                    "topic": d.get("topic"),
                }
            )
        return out


# ── N7: List educational content ─────────────────────────────────────────────
def list_content(body: Dict[str, Any]) -> Dict[str, Any]:
    ks._require(body, "audience")
    ks._check_enum(body["audience"], ("patient", "doctor"), "audience")
    if body.get("language") is not None:
        ks._check_language(body["language"])

    audience = body["audience"]
    topic = body.get("topic")
    language = body.get("language")

    if _use_postgres():
        with get_db_cursor() as cur:
            cur.execute(
                """
                SELECT content_id, topic, language, title, review_status, updated_at
                  FROM education_content
                 WHERE (%s = 'doctor' OR review_status = 'approved')
                   AND (%s::text IS NULL OR topic = %s)
                   AND (%s::text IS NULL OR language = %s)
                 ORDER BY updated_at DESC, content_id
                """,
                (audience, topic, topic, language, language),
            )
            rows = [dict(r) for r in cur.fetchall()]
    else:
        store = _ensure_mem_edu()
        with ks._MEM_LOCK:
            rows = [
                copy.deepcopy(c)
                for c in store["education"].values()
                if (audience == "doctor" or c["review_status"] == "approved")
                and (topic is None or c["topic"] == topic)
                and (language is None or c["language"] == language)
            ]
            rows.sort(key=lambda r: (r["updated_at"], r["content_id"]), reverse=True)

    items = [
        {
            "content_id": r["content_id"],
            "topic": r["topic"],
            "language": r["language"],
            "title": r["title"],
            "review_status": r["review_status"],
            "updated_at": ks._iso(r["updated_at"]),
        }
        for r in rows
    ]
    return {"items": items, "total": len(items)}


# ── N8: Get one educational content item ─────────────────────────────────────
def get_content(body: Dict[str, Any]) -> Dict[str, Any]:
    ks._require(body, "content_id", "audience")
    ks._check_enum(body["audience"], ("patient", "doctor"), "audience")
    content_id = body["content_id"]
    audience = body["audience"]

    if _use_postgres():
        with get_db_cursor() as cur:
            cur.execute("SELECT * FROM education_content WHERE content_id = %s", (content_id,))
            row = cur.fetchone()
            c = dict(row) if row else None
    else:
        store = _ensure_mem_edu()
        with ks._MEM_LOCK:
            raw = store["education"].get(content_id)
            c = copy.deepcopy(raw) if raw else None

    if not c:
        raise AppError(404, "CONTENT_NOT_FOUND", "Content not found")
    if audience == "patient" and c["review_status"] != "approved":
        raise AppError(403, "CONTENT_NOT_APPROVED", "Content is not approved yet")

    srcs = _sources_for(content_id)
    translations: List[Dict[str, str]] = []
    if c.get("translation_group"):
        if _use_postgres():
            with get_db_cursor() as cur:
                cur.execute(
                    """
                    SELECT content_id, language
                      FROM education_content
                     WHERE translation_group = %s
                       AND content_id <> %s
                       AND (%s = 'doctor' OR review_status = 'approved')
                     ORDER BY language, content_id
                    """,
                    (c["translation_group"], content_id, audience),
                )
                translations = [{"language": t["language"], "content_id": t["content_id"]} for t in cur.fetchall()]
        else:
            store = _ensure_mem_edu()
            with ks._MEM_LOCK:
                translations = sorted(
                    [
                        {"language": t["language"], "content_id": t["content_id"]}
                        for t in store["education"].values()
                        if t.get("translation_group") == c["translation_group"]
                        and t["content_id"] != content_id
                        and (audience == "doctor" or t["review_status"] == "approved")
                    ],
                    key=lambda t: (t["language"], t["content_id"]),
                )

    seen, sources = set(), []
    for s in srcs:
        key = (s["document_id"], s.get("page"))
        if key not in seen:
            seen.add(key)
            sources.append(ks.source_out(s))

    result: Dict[str, Any] = {
        "content_id": c["content_id"],
        "topic": c["topic"],
        "language": c["language"],
        "title": c["title"],
        "text": c["text"],
        "caption": c.get("caption"),
        "image": _image_out(c),
        "audio": {"url": c.get("audio_url"), "transcript": c["audio_transcript"]},
        "sources": sources,
        "review_status": c["review_status"],
        "reviewed_by": c.get("reviewed_by") if c["review_status"] != "pending" else None,
        "reviewed_at": ks._iso(c.get("reviewed_at")) if c["review_status"] != "pending" else None,
        "translations": translations,
        "updated_at": ks._iso(c["updated_at"]),
    }
    if audience == "doctor":
        media_state = media.get_media_status(content_id)
        audio_url = c.get("audio_url")
        result["safety_flags"] = c.get("safety_flags") or []
        result["audio_status"] = "ready" if audio_url else media_state.get("audio_status") or "missing"
        result["media_error"] = media_state.get("media_error")
    return result


# ── N9: Generate educational content ─────────────────────────────────────────
def _clean(out: Dict[str, Any], fields: Tuple[str, ...]) -> Dict[str, Any]:
    cleaned: Dict[str, Any] = {k: (out.get(k) or "").strip() for k in fields}
    if any(not v for v in cleaned.values()):
        raise AppError(502, "AI_INVALID_OUTPUT", "AI answer had empty fields")
    points = [str(p).strip() for p in (out.get("key_points") or []) if str(p).strip()][:3]
    cleaned["key_points"] = points or media.derive_key_points(cleaned.get("text", ""))
    return cleaned


def _generate_checked(
    *,
    language: str,
    passages: List[str],
    reference_texts: Optional[List[str]],
    call,
):
    fields, raw, model = call("")
    flags = safety.screen(fields, language, passages, reference_texts)
    if _env_bool("EDUCATION_SAFETY_RETRY", True) and safety.has_blocking(flags):
        try:
            fields2, raw2, model2 = call(safety.feedback(flags))
            flags2 = safety.screen(fields2, language, passages, reference_texts)
            b1 = sum(1 for f in flags if f.get("severity") == "blocking")
            b2 = sum(1 for f in flags2 if f.get("severity") == "blocking")
            if b2 <= b1:
                fields, raw, model, flags = fields2, raw2, model2, flags2
        except AppError as exc:
            log.warning("Safety rewrite failed (%s); keeping first draft with flags", exc.code)
    return fields, raw, model, flags


def _fallback_item(
    rows: List[Dict[str, Any]],
    topic: str,
    language: str,
    reason: Optional[str] = None,
) -> Optional[Tuple[Dict[str, Any], List[Dict[str, str]]]]:
    same = [r for r in rows if r.get("language") == language]
    if not same:
        return None
    text = ""
    for r in same:
        piece = " ".join(r["text"].split())
        if text and len(text) + len(piece) > 1200:
            break
        text = f"{text} {piece}".strip()
    text = f"{text} {DOCTOR_LINE[language]}"
    title = topic.strip().title() if language == "en" else topic.strip()
    caption = f"Key information about {topic.strip()}" if language == "en" else f"معلومات أساسية عن {topic.strip()}"
    alt_text = (
        f"Illustrated card with the key points about {topic.strip()}"
        if language == "en"
        else f"بطاقة مصورة بأهم النقاط حول {topic.strip()}"
    )
    fields: Dict[str, Any] = {
        "title": title,
        "text": text,
        "caption": caption,
        "image_alt_text": alt_text,
        "audio_transcript": text,
        "key_points": media.derive_key_points(text),
    }
    reason_suffix = f" ({reason})" if reason else ""
    flags = [
        {
            "type": "fallback_extractive_draft",
            "severity": "review",
            "text": f"The AI service was unavailable{reason_suffix}: this text is copied from the sources and needs a doctor to rewrite it.",
        }
    ]
    return fields, flags


def generate_content(body: Dict[str, Any]) -> Dict[str, Any]:
    ks._require(body, "topic")
    ks._max_len(body["topic"], "topic", 100)
    languages = body.get("languages")
    if not isinstance(languages, list) or not languages:
        raise AppError(400, "INVALID_INPUT", "languages must be a non-empty list", ['languages is required, e.g. ["en", "ar"]'])
    for lang in languages:
        if lang not in ("ar", "en"):
            raise AppError(400, "UNSUPPORTED_LANGUAGE", "Language is not supported", ["languages: use 'ar' or 'en'"])
    languages = list(dict.fromkeys(languages))
    topic = body["topic"].strip()
    actor = body.get("requested_by") or "system"

    rows = ks.retrieve(topic, top_k=6, workflow_id="education-generate")
    if not rows:
        raise AppError(422, "NO_SOURCES_FOUND", "The knowledge base has nothing reliable about this topic")

    passage_texts = [r["text"] for r in rows]
    passages = "\n\n".join(
        f"[{r['chunk_id']}] ({r['title']}, {r.get('organization') or 'n/a'}, p.{r.get('page')}): {r['text']}"
        for r in rows
    )
    by_id = {r["chunk_id"]: r for r in rows}

    warnings: List[str] = []
    versions: Dict[str, Dict[str, Any]] = {}
    used = rows
    primary_lang = languages[0]
    ai_error: Optional[AppError] = None
    fallback_enabled = _env_bool("EDUCATION_FALLBACK_ENABLED", True)

    def write(extra: str):
        user = f"Topic: {topic}\nWrite in: {LANG_NAME[primary_lang]}\n\nPassages:\n{passages}"
        res = kp.generate_knowledge_llm(
            workflow_id="education-generate",
            prompt_version="explain_v1",
            system_prompt=WRITE_SYSTEM,
            user_prompt=user + (f"\n\n{extra}" if extra else ""),
            response_schema=CONTENT_SCHEMA,
            temperature=0.2,
            actor=actor,
        )
        return _clean(res["output"], FIELDS), res["output"], res["model"]

    try:
        fields, raw, model, flags = _generate_checked(
            language=primary_lang,
            passages=passage_texts,
            reference_texts=None,
            call=write,
        )
        used = [by_id[c] for c in dict.fromkeys(raw.get("used_chunk_ids") or []) if c in by_id] or rows
        versions[primary_lang] = {
            "fields": fields,
            "flags": flags,
            "prompt_version": "explain_v1",
            "model": model,
            "source": "ai",
        }
    except AppError as exc:
        if not (exc.status_code in (502, 503) and fallback_enabled):
            raise
        ai_error = exc
        fb = _fallback_item(rows, topic, primary_lang, exc.error)
        if fb:
            versions[primary_lang] = {
                "fields": fb[0],
                "flags": fb[1],
                "prompt_version": "fallback_v1",
                "model": "fallback-extractive",
                "source": "fallback",
            }
            warnings.append(f"{primary_lang}: {exc.error} — saved extractive fallback draft instead.")
        else:
            warnings.append(f"{primary_lang}: {exc.error} (sources are not in this language)")

    primary_fields = versions.get(primary_lang, {}).get("fields")
    for lang in languages[1:]:
        if primary_fields and versions[primary_lang]["source"] == "ai":
            def translate(extra: str, lang=lang):
                user = (
                    f"Translate into {LANG_NAME[lang]}:\n"
                    + "\n".join(f"{k}: {primary_fields[k]}" for k in FIELDS)
                    + "\nkey_points: "
                    + " | ".join(primary_fields["key_points"])
                )
                res = kp.generate_knowledge_llm(
                    workflow_id="education-generate",
                    prompt_version="translate_v1",
                    system_prompt=TRANSLATE_SYSTEM,
                    user_prompt=user + (f"\n\n{extra}" if extra else ""),
                    response_schema=TRANSLATION_SCHEMA,
                    temperature=0.1,
                    actor=actor,
                )
                return _clean(res["output"], FIELDS), res["output"], res["model"]

            try:
                f2, _, model2, flags2 = _generate_checked(
                    language=lang,
                    passages=passage_texts,
                    reference_texts=[primary_fields["text"], primary_fields["audio_transcript"]],
                    call=translate,
                )
                versions[lang] = {
                    "fields": f2,
                    "flags": flags2,
                    "prompt_version": "translate_v1",
                    "model": model2,
                    "source": "ai",
                }
                continue
            except AppError as exc:
                if not (exc.status_code in (502, 503) and fallback_enabled):
                    raise
                ai_error = ai_error or exc

        fb = _fallback_item(rows, topic, lang, ai_error.error if ai_error else None)
        if fb:
            versions[lang] = {
                "fields": fb[0],
                "flags": fb[1],
                "prompt_version": "fallback_v1",
                "model": "fallback-extractive",
                "source": "fallback",
            }
            reason = ai_error.error if ai_error else "AI service is unavailable"
            warnings.append(f"{lang}: {reason} — saved extractive fallback draft instead.")
        else:
            reason = ai_error.error if ai_error else "AI unavailable"
            warnings.append(f"{lang}: {reason}, version not created (try again later)")

    if not versions:
        raise ai_error or AppError(503, "AI_UNAVAILABLE", "AI service is unavailable")

    slug = re.sub(r"[^a-z0-9]+", "_", topic.lower()).strip("_")[:40] or "topic"
    group = f"tg_{slug}_{uuid.uuid4().hex[:6]}"
    items: List[Dict[str, Any]] = []

    if _use_postgres():
        with get_db_cursor() as cur:
            for lang in languages:
                if lang not in versions:
                    continue
                v = versions[lang]
                f = v["fields"]
                cur.execute(
                    """
                    INSERT INTO education_content
                    (topic, language, translation_group, title, text, caption,
                     image_url, image_alt_text, audio_url, audio_transcript,
                     review_status, requested_by, model, prompt_version, key_points, safety_flags)
                    VALUES (%s, %s, %s, %s, %s, %s, NULL, %s, NULL, %s, 'pending', %s, %s, %s, %s, %s)
                    RETURNING content_id
                    """,
                    (
                        topic,
                        lang,
                        group,
                        f["title"],
                        f["text"],
                        f["caption"],
                        f["image_alt_text"],
                        f["audio_transcript"],
                        actor,
                        v["model"],
                        v["prompt_version"],
                        Json(f["key_points"]),
                        Json(v["flags"]),
                    ),
                )
                content_id = cur.fetchone()["content_id"]
                for pos, r in enumerate(used, start=1):
                    cur.execute(
                        """
                        INSERT INTO education_sources (content_id, document_id, chunk_id, page, passage_text, position)
                        VALUES (%s, %s, %s, %s, %s, %s)
                        """,
                        (content_id, r["document_id"], r["chunk_id"], r.get("page"), r["text"], pos),
                    )
                items.append({"content_id": content_id, "language": lang, "review_status": "pending"})
    else:
        store = _ensure_mem_edu()
        with ks._MEM_LOCK:
            now = now_cairo_iso()
            for lang in languages:
                if lang not in versions:
                    continue
                v = versions[lang]
                f = v["fields"]
                store["edu_seq"] += 1
                content_id = f"edu_{store['edu_seq']:04d}"
                store["education"][content_id] = {
                    "content_id": content_id,
                    "topic": topic,
                    "language": lang,
                    "translation_group": group,
                    "title": f["title"],
                    "text": f["text"],
                    "caption": f["caption"],
                    "image_url": None,
                    "image_alt_text": f["image_alt_text"],
                    "audio_url": None,
                    "audio_transcript": f["audio_transcript"],
                    "key_points": f["key_points"],
                    "safety_flags": v["flags"],
                    "review_status": "pending",
                    "reviewed_by": None,
                    "reviewed_at": None,
                    "review_reason": None,
                    "requested_by": actor,
                    "model": v["model"],
                    "prompt_version": v["prompt_version"],
                    "created_at": now,
                    "updated_at": now,
                }
                for pos, r in enumerate(used, start=1):
                    store["education_sources"].append(
                        {
                            "content_id": content_id,
                            "document_id": r["document_id"],
                            "chunk_id": r["chunk_id"],
                            "page": r.get("page"),
                            "passage_text": r["text"],
                            "position": pos,
                        }
                    )
                items.append({"content_id": content_id, "language": lang, "review_status": "pending"})

    for item in items:
        v = versions[item["language"]]
        ks._audit_safe(
            actor=actor,
            action="education_generated",
            workflow_id="education-generate",
            entity_type="education_content",
            entity_id=item["content_id"],
            model=v["model"],
            prompt_version=v["prompt_version"],
        )

    results = media.generate_many([i["content_id"] for i in items])
    for item in items:
        v, m = versions[item["language"]], results.get(item["content_id"], {})
        item.update(
            image_url=m.get("image_url"),
            audio_url=m.get("audio_url"),
            source=v["source"],
            safety_flags=sorted({f["type"] for f in v["flags"]}),
        )
        warnings += [f"{item['language']}: {w}" for w in m.get("warnings", [])]

    out: Dict[str, Any] = {"items": items}
    if warnings:
        out["warnings"] = warnings
    return out


# ── X2 & post-edit media refresh ─────────────────────────────────────────────
def regenerate_media(body: Dict[str, Any]) -> Dict[str, Any]:
    ks._require(body, "content_id")
    content_id = body["content_id"]
    if not media._get_education_row(content_id):
        raise AppError(404, "CONTENT_NOT_FOUND", "Content not found")
    res = media.generate_for(content_id, image=True, audio=True)
    ks._audit_safe(
        actor=body.get("requested_by") or "system",
        action="education_media_generated",
        workflow_id="education-media",
        entity_type="education_content",
        entity_id=content_id,
    )
    return {"content_id": content_id, **res}


def after_review_edit(content_id: str, edited: Dict[str, Any]) -> None:
    try:
        if "text" in edited:
            pts = media.derive_key_points(edited["text"])
            if _use_postgres():
                with get_db_cursor() as cur:
                    cur.execute(
                        "UPDATE education_content SET key_points = %s WHERE content_id = %s",
                        (Json(pts), content_id),
                    )
            else:
                store = _ensure_mem_edu()
                with ks._MEM_LOCK:
                    edu = store["education"].get(content_id)
                    if edu is not None:
                        edu["key_points"] = pts
        redo_image = any(k in edited for k in ("title", "text", "caption", "alt_text"))
        redo_audio = "audio_transcript" in edited
        if redo_image or redo_audio:
            media.generate_for(content_id, image=redo_image, audio=redo_audio)
    except Exception:
        log.exception("Could not refresh media after edit of %s", content_id)


# ── N10: Pending review queue ────────────────────────────────────────────────
def pending_list(body: Dict[str, Any]) -> Dict[str, Any]:
    if body.get("language") is not None:
        ks._check_language(body["language"])
    limit = ks._int_in_range(body.get("limit"), "limit", 1, 100, default=50)
    language = body.get("language")

    if _use_postgres():
        with get_db_cursor() as cur:
            cur.execute(
                """
                SELECT * FROM education_content
                 WHERE review_status = 'pending'
                   AND (%s::text IS NULL OR language = %s)
                 ORDER BY created_at DESC, content_id DESC
                 LIMIT %s
                """,
                (language, language, limit),
            )
            rows = [dict(r) for r in cur.fetchall()]
    else:
        store = _ensure_mem_edu()
        with ks._MEM_LOCK:
            rows = [
                copy.deepcopy(c)
                for c in store["education"].values()
                if c["review_status"] == "pending" and (language is None or c["language"] == language)
            ]
            rows.sort(key=lambda r: (r["created_at"], r["content_id"]), reverse=True)
            rows = rows[:limit]

    items: List[Dict[str, Any]] = []
    for c in rows:
        media_state = media.get_media_status(c["content_id"])
        audio_url = c.get("audio_url")
        audio_status = (
            "ready"
            if audio_url
            else media_state.get("audio_status") or "missing"
        )
        items.append(
            {
                "content_id": c["content_id"],
                "topic": c["topic"],
                "language": c["language"],
                "title": c["title"],
                "text": c["text"],
                "caption": c.get("caption"),
                "alt_text": c.get("image_alt_text"),
                "audio_transcript": c["audio_transcript"],
                "image": _image_out(c),
                "audio_url": audio_url,
                "audio_status": audio_status,
                "media_error": media_state.get("media_error"),
                "safety_flags": c.get("safety_flags") or [],
                "source_passages": [
                    {"chunk_id": s["chunk_id"], "text": s["passage_text"], "source": ks.source_out(s)}
                    for s in _sources_for(c["content_id"])
                ],
                "created_at": ks._iso(c["created_at"]),
            }
        )
    return {"items": items, "total": len(items)}
