"""Nourhan: multilingual educational content (N7-N10).

Content is written ONLY from retrieved knowledge-base passages. No passages -> no content
(NO_SOURCES_FOUND). Everything is saved as review_status='pending' and is invisible to
patients until a doctor approves it through /api/approvals (S4).
"""
from __future__ import annotations

import logging
import re
import uuid

from psycopg.types.json import Jsonb

from app import db
from app.config import settings
from app.errors import ApiError, invalid_input, not_found
from app.providers import llm
from app.services import knowledge, media, safety
from app.services.audit import log_audit_safe
from app.timeutil import iso
from app.validation import LANGUAGES, check_enum, check_language, int_in_range, max_len, require

log = logging.getLogger("medassist.education")

LANG_NAME = {"en": "English", "ar": "Modern Standard Arabic"}


def _image_out(r: dict) -> dict | None:
    if not r.get("image_url"):
        return None
    return {"url": r["image_url"], "alt_text": r["image_alt_text"]}


def _sources(cur, content_id: str) -> list[dict]:
    cur.execute("""SELECT s.chunk_id, s.page, s.passage_text, s.position, d.document_id, d.title, d.organization,
                          d.year, d.topic
                     FROM education_sources s JOIN knowledge_documents d ON d.document_id = s.document_id
                    WHERE s.content_id = %s ORDER BY s.position, s.source_id""", (content_id,))
    return cur.fetchall()


# --------------------------------------------------------------------------- N7
def list_content(body: dict) -> dict:
    require(body, "audience")
    check_enum(body["audience"], ("patient", "doctor"), "audience")
    check_language(body.get("language"), allow_none=True)
    rows = db.fetch_all(
        """SELECT content_id, topic, language, title, review_status, updated_at FROM education_content
            WHERE (%s = 'doctor' OR review_status = 'approved')
              AND (%s::text IS NULL OR topic = %s) AND (%s::text IS NULL OR language = %s)
            ORDER BY updated_at DESC, content_id""",
        (body["audience"], body.get("topic"), body.get("topic"), body.get("language"), body.get("language")),
    )
    items = [{"content_id": r["content_id"], "topic": r["topic"], "language": r["language"], "title": r["title"],
              "review_status": r["review_status"], "updated_at": iso(r["updated_at"])} for r in rows]
    return {"items": items, "total": len(items)}


# --------------------------------------------------------------------------- N8
def get_content(body: dict) -> dict:
    require(body, "content_id", "audience")
    check_enum(body["audience"], ("patient", "doctor"), "audience")
    with db.transaction() as cur:
        cur.execute("SELECT * FROM education_content WHERE content_id = %s", (body["content_id"],))
        c = cur.fetchone()
        if not c:
            raise not_found("CONTENT_NOT_FOUND", "Content not found")
        if body["audience"] == "patient" and c["review_status"] != "approved":
            raise ApiError(403, "CONTENT_NOT_APPROVED", "Content is not approved yet")
        srcs = _sources(cur, c["content_id"])
        translations = []
        if c["translation_group"]:
            cur.execute("""SELECT content_id, language FROM education_content
                            WHERE translation_group = %s AND content_id <> %s
                              AND (%s = 'doctor' OR review_status = 'approved')
                            ORDER BY language, content_id""",
                        (c["translation_group"], c["content_id"], body["audience"]))
            translations = [{"language": t["language"], "content_id": t["content_id"]} for t in cur.fetchall()]
    seen, sources = set(), []
    for s in srcs:
        key = (s["document_id"], s["page"])
        if key not in seen:
            seen.add(key)
            sources.append(knowledge.source_out(s))
    return {
        "content_id": c["content_id"], "topic": c["topic"], "language": c["language"], "title": c["title"],
        "text": c["text"], "caption": c["caption"], "image": _image_out(c),
        "audio": {"url": c["audio_url"], "transcript": c["audio_transcript"]},
        "sources": sources, "review_status": c["review_status"],
        "reviewed_by": c["reviewed_by"] if c["review_status"] != "pending" else None,
        "reviewed_at": iso(c["reviewed_at"]) if c["review_status"] != "pending" else None,
        "translations": translations, "updated_at": iso(c["updated_at"]),
        **({"safety_flags": c["safety_flags"] or []} if body["audience"] == "doctor" else {}),
    }


# --------------------------------------------------------------------------- N9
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
    "properties": {**{k: {"type": "string"} for k in FIELDS}, "key_points": {"type": "array", "items": {"type": "string"}}},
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
DOCTOR_LINE = {"en": "Ask your doctor about your own situation.", "ar": "اسأل طبيبك عن حالتك الخاصة."}


def _clean(out: dict, fields: tuple[str, ...]) -> dict:
    cleaned = {k: (out.get(k) or "").strip() for k in fields}
    missing = [k for k, v in cleaned.items() if not v]
    if missing:
        raise ApiError(502, "AI_INVALID_OUTPUT", "AI answer had empty fields")
    points = [str(p).strip() for p in (out.get("key_points") or []) if str(p).strip()][:3]
    cleaned["key_points"] = points or media.derive_key_points(cleaned.get("text", ""))
    return cleaned


def _is_ai_failure(exc: ApiError) -> bool:
    return exc.status in (502, 503)


def _generate_checked(*, language: str, passages: list[str], reference_texts: list[str] | None, call, actor: str):
    """Run `call(extra_prompt)` -> (cleaned fields, raw output, model). Screens the text and rewrites ONCE
    when it contains dosing / diagnosis / treatment-change wording. Returns (fields, raw, model, flags)."""
    fields, raw, model = call("")
    flags = safety.screen(fields, language, passages, reference_texts)
    if settings.EDUCATION_SAFETY_RETRY and safety.has_blocking(flags):
        log.warning("Draft (%s) failed the safety screen (%s); rewriting once", language,
                    ", ".join(sorted({f["type"] for f in flags if f["severity"] == "blocking"})))
        try:
            fields2, raw2, model2 = call(safety.feedback(flags))
            flags2 = safety.screen(fields2, language, passages, reference_texts)
            if len([f for f in flags2 if f["severity"] == "blocking"]) <= len([f for f in flags if f["severity"] == "blocking"]):
                fields, raw, model, flags = fields2, raw2, model2, flags2
        except ApiError as exc:
            log.warning("Rewrite failed (%s); keeping the first draft with its flags", exc.code)
    return fields, raw, model, flags


def _fallback_item(rows: list[dict], topic: str, language: str) -> tuple[dict, list[dict]] | None:
    """AI unavailable: build a draft by copying the best source passages (no AI). Only possible when the
    passages are in the requested language. A doctor must rewrite/approve it; it is flagged."""
    same = [r for r in rows if r.get("language") == language]
    if not same:
        return None
    text, used = "", 0
    for r in same:
        piece = " ".join(r["text"].split())
        if text and len(text) + len(piece) > 1200:
            break
        text = f"{text} {piece}".strip()
        used += 1
    text = f"{text} {DOCTOR_LINE[language]}"
    title = topic.strip().title() if language == "en" else topic.strip()
    caption = f"Key information about {topic.strip()}" if language == "en" else f"معلومات أساسية عن {topic.strip()}"
    fields = {"title": title, "text": text, "caption": caption,
              "image_alt_text": f"Illustrated card with the key points about {topic.strip()}" if language == "en"
              else f"بطاقة مصورة بأهم النقاط حول {topic.strip()}",
              "audio_transcript": text, "key_points": media.derive_key_points(text)}
    flags = [{"type": "fallback_extractive_draft", "severity": "review",
              "text": "The AI service was unavailable: this text is copied from the sources and needs a doctor to rewrite it."}]
    return fields, flags


def generate_content(body: dict) -> dict:
    require(body, "topic")
    max_len(body["topic"], "topic", 100)
    languages = body.get("languages")
    if not isinstance(languages, list) or not languages:
        raise invalid_input("languages must be a non-empty list", ["languages is required, e.g. [\"en\", \"ar\"]"])
    for lang in languages:
        if lang not in LANGUAGES:
            raise ApiError(400, "UNSUPPORTED_LANGUAGE", "Language is not supported", ["languages: use 'ar' or 'en'"])
    languages = list(dict.fromkeys(languages))
    topic = body["topic"].strip()
    actor = body.get("requested_by") or "system"

    rows = knowledge.retrieve(topic, top_k=6, workflow_id="education-generate")
    if not rows:
        raise ApiError(422, "NO_SOURCES_FOUND", "The knowledge base has nothing reliable about this topic")
    passage_texts = [r["text"] for r in rows]
    passages = "\n\n".join(f"[{r['chunk_id']}] ({r['title']}, {r['organization'] or 'n/a'}, p.{r['page']}): {r['text']}"
                           for r in rows)
    by_id = {r["chunk_id"]: r for r in rows}

    warnings: list[str] = []
    versions: dict[str, dict] = {}   # language -> {"fields", "flags", "prompt_version", "model", "source"}
    used = rows
    primary_lang = languages[0]
    ai_error: ApiError | None = None

    def write(extra: str):
        user = f"Topic: {topic}\nWrite in: {LANG_NAME[primary_lang]}\n\nPassages:\n{passages}"
        res = llm.generate(workflow_id="education-generate", prompt_version="explain_v1", system_prompt=WRITE_SYSTEM,
                           user_prompt=user + (f"\n\n{extra}" if extra else ""), response_schema=CONTENT_SCHEMA,
                           temperature=0.2, actor=actor)
        return _clean(res["output"], FIELDS), res["output"], res["model"]

    try:
        fields, raw, model, flags = _generate_checked(language=primary_lang, passages=passage_texts,
                                                      reference_texts=None, call=write, actor=actor)
        used = [by_id[c] for c in dict.fromkeys(raw.get("used_chunk_ids") or []) if c in by_id] or rows
        versions[primary_lang] = {"fields": fields, "flags": flags, "prompt_version": "explain_v1", "model": model,
                                  "source": "ai"}
    except ApiError as exc:
        if not (_is_ai_failure(exc) and settings.EDUCATION_FALLBACK_ENABLED):
            raise
        ai_error = exc
        log.warning("AI unavailable for N9 (%s): using the extractive fallback where possible", exc.code)
        fb = _fallback_item(rows, topic, primary_lang)
        if fb:
            versions[primary_lang] = {"fields": fb[0], "flags": fb[1], "prompt_version": "fallback_v1",
                                      "model": "fallback-extractive", "source": "fallback"}
        else:
            warnings.append(f"{primary_lang}: AI unavailable and the sources are not in this language")

    primary_fields = versions.get(primary_lang, {}).get("fields")
    for lang in languages[1:]:
        if primary_fields and versions[primary_lang]["source"] == "ai":
            def translate(extra: str, lang=lang):
                user = (f"Translate into {LANG_NAME[lang]}:\n"
                        + "\n".join(f"{k}: {primary_fields[k]}" for k in FIELDS)
                        + "\nkey_points: " + " | ".join(primary_fields["key_points"]))
                res = llm.generate(workflow_id="education-generate", prompt_version="translate_v1",
                                   system_prompt=TRANSLATE_SYSTEM, user_prompt=user + (f"\n\n{extra}" if extra else ""),
                                   response_schema=TRANSLATION_SCHEMA, temperature=0.1, actor=actor)
                return _clean(res["output"], FIELDS), res["output"], res["model"]
            try:
                f2, _, model2, flags2 = _generate_checked(
                    language=lang, passages=passage_texts, call=translate, actor=actor,
                    reference_texts=[primary_fields["text"], primary_fields["audio_transcript"]])
                versions[lang] = {"fields": f2, "flags": flags2, "prompt_version": "translate_v1", "model": model2,
                                  "source": "ai"}
                continue
            except ApiError as exc:
                if not (_is_ai_failure(exc) and settings.EDUCATION_FALLBACK_ENABLED):
                    raise
                ai_error = ai_error or exc
        fb = _fallback_item(rows, topic, lang)
        if fb:
            versions[lang] = {"fields": fb[0], "flags": fb[1], "prompt_version": "fallback_v1",
                              "model": "fallback-extractive", "source": "fallback"}
        else:
            warnings.append(f"{lang}: AI unavailable, version not created (try again later)")

    if not versions:
        raise ai_error or ApiError(503, "AI_UNAVAILABLE", "AI service is unavailable")

    slug = re.sub(r"[^a-z0-9]+", "_", topic.lower()).strip("_")[:40] or "topic"
    group = f"tg_{slug}_{uuid.uuid4().hex[:6]}"
    items = []
    with db.transaction() as cur:
        for lang in languages:
            if lang not in versions:
                continue
            v = versions[lang]
            f = v["fields"]
            cur.execute(
                """INSERT INTO education_content (topic, language, translation_group, title, text, caption,
                                                  image_url, image_alt_text, audio_url, audio_transcript,
                                                  review_status, requested_by, model, prompt_version,
                                                  key_points, safety_flags)
                   VALUES (%s, %s, %s, %s, %s, %s, NULL, %s, NULL, %s, 'pending', %s, %s, %s, %s, %s)
                   RETURNING content_id""",
                (topic, lang, group, f["title"], f["text"], f["caption"], f["image_alt_text"], f["audio_transcript"],
                 actor, v["model"], v["prompt_version"], Jsonb(f["key_points"]), Jsonb(v["flags"])),
            )
            content_id = cur.fetchone()["content_id"]
            for pos, r in enumerate(used, start=1):
                cur.execute("""INSERT INTO education_sources (content_id, document_id, chunk_id, page, passage_text,
                                                              position) VALUES (%s, %s, %s, %s, %s, %s)""",
                            (content_id, r["document_id"], r["chunk_id"], r["page"], r["text"], pos))
            items.append({"content_id": content_id, "language": lang, "review_status": "pending"})
    for item in items:
        v = versions[item["language"]]
        log_audit_safe(actor=actor, action="education_generated", workflow_id="education-generate",
                       entity_type="education_content", entity_id=item["content_id"], model=v["model"],
                       prompt_version=v["prompt_version"])

    # multimedia: illustrated card + spoken version for every item (never blocks the response)
    results = media.generate_many([i["content_id"] for i in items])
    for item in items:
        v, m = versions[item["language"]], results.get(item["content_id"], {})
        item.update(image_url=m.get("image_url"), audio_url=m.get("audio_url"), source=v["source"],
                    safety_flags=sorted({f["type"] for f in v["flags"]}))
        warnings += [f"{item['language']}: {w}" for w in m.get("warnings", [])]
    out: dict = {"items": items}
    if warnings:
        out["warnings"] = warnings
    return out


# --------------------------------------------------------------------------- media (addition)
def regenerate_media(body: dict) -> dict:
    """ADDITION: (re)create the image and audio of one item, e.g. after TTS was down during N9."""
    require(body, "content_id")
    row = db.fetch_one("SELECT content_id FROM education_content WHERE content_id = %s", (body["content_id"],))
    if not row:
        raise not_found("CONTENT_NOT_FOUND", "Content not found")
    res = media.generate_for(body["content_id"], image=True, audio=True)
    log_audit_safe(actor=body.get("requested_by") or "system", action="education_media_generated",
                   workflow_id="education-media", entity_type="education_content", entity_id=body["content_id"])
    return {"content_id": body["content_id"], **res}


def after_review_edit(content_id: str, edited: dict) -> None:
    """Called by S4 after a doctor EDITED an item, so the image and audio match the approved wording."""
    try:
        if "text" in edited:
            db.fetch_one("UPDATE education_content SET key_points = %s WHERE content_id = %s RETURNING content_id",
                         (Jsonb(media.derive_key_points(edited["text"])), content_id))
        redo_image = any(k in edited for k in ("title", "text", "caption", "alt_text"))
        redo_audio = "audio_transcript" in edited
        if redo_image or redo_audio:
            media.generate_for(content_id, image=redo_image, audio=redo_audio)
    except Exception:  # noqa: BLE001 - the review itself already succeeded
        log.exception("Could not refresh media after the edit of %s", content_id)


# --------------------------------------------------------------------------- N10
def pending_list(body: dict) -> dict:
    check_language(body.get("language"), allow_none=True)
    limit = int_in_range(body.get("limit"), "limit", 1, 100, default=50)
    items = []
    with db.transaction() as cur:
        cur.execute("""SELECT * FROM education_content WHERE review_status = 'pending'
                         AND (%s::text IS NULL OR language = %s) ORDER BY created_at, content_id LIMIT %s""",
                    (body.get("language"), body.get("language"), limit))
        for c in cur.fetchall():
            items.append({
                "content_id": c["content_id"], "topic": c["topic"], "language": c["language"], "title": c["title"],
                "text": c["text"], "caption": c["caption"], "alt_text": c["image_alt_text"],
                "audio_transcript": c["audio_transcript"], "image": _image_out(c), "audio_url": c["audio_url"],
                "safety_flags": c["safety_flags"] or [],
                "source_passages": [{"chunk_id": s["chunk_id"], "text": s["passage_text"],
                                     "source": knowledge.source_out(s)} for s in _sources(cur, c["content_id"])],
                "created_at": iso(c["created_at"]),
            })
    return {"items": items, "total": len(items)}
