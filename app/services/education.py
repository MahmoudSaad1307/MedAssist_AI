"""Nourhan: multilingual educational content (N7-N10).

Content is written ONLY from retrieved knowledge-base passages. No passages -> no content
(NO_SOURCES_FOUND). Everything is saved as review_status='pending' and is invisible to
patients until a doctor approves it through /api/approvals (S4).
"""
from __future__ import annotations

import logging
import re
import uuid

from app import db
from app.config import settings
from app.errors import ApiError, invalid_input, not_found
from app.providers import llm, tts
from app.services import knowledge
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
    }


# --------------------------------------------------------------------------- N9
CONTENT_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "properties": {
        "title": {"type": "string"},
        "text": {"type": "string"},
        "caption": {"type": "string"},
        "image_alt_text": {"type": "string"},
        "audio_transcript": {"type": "string"},
        "used_chunk_ids": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["title", "text", "caption", "image_alt_text", "audio_transcript", "used_chunk_ids"],
}
TRANSLATION_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "properties": {k: {"type": "string"} for k in ("title", "text", "caption", "image_alt_text", "audio_transcript")},
    "required": ["title", "text", "caption", "image_alt_text", "audio_transcript"],
}
WRITE_SYSTEM = (
    "You write short patient education material from the numbered source passages ONLY. Do not add any fact "
    "that is not in the passages. Use plain language (about a 6th-8th grade reading level), 120 to 250 words, "
    "short sentences, no diagnosis, no dosing, no treatment instructions; end by suggesting the reader ask "
    "their doctor about their own situation. Also write: a one-sentence caption for a simple illustrative "
    "diagram of the main idea; alt text that describes that diagram for a screen-reader user; and an "
    "audio_transcript, which is the same explanation written to be read aloud. List the chunk_ids you used."
)
TRANSLATE_SYSTEM = (
    "You translate patient education material faithfully. Do not add, remove or change any medical "
    "information. Keep it plain and easy to read. Return the same fields, translated."
)


def _clean(out: dict, fields: tuple[str, ...]) -> dict:
    cleaned = {k: (out.get(k) or "").strip() for k in fields}
    missing = [k for k, v in cleaned.items() if not v]
    if missing:
        raise ApiError(502, "AI_INVALID_OUTPUT", "AI answer had empty fields")
    return cleaned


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

    rows = knowledge.retrieve(topic, top_k=6,
                              workflow_id="education-generate")
    if not rows:
        raise ApiError(422, "NO_SOURCES_FOUND", "The knowledge base has nothing reliable about this topic")

    primary_lang = languages[0]
    passages = "\n\n".join(f"[{r['chunk_id']}] ({r['title']}, {r['organization'] or 'n/a'}, p.{r['page']}): {r['text']}"
                           for r in rows)
    res = llm.generate(workflow_id="education-generate", prompt_version="explain_v1", system_prompt=WRITE_SYSTEM,
                       user_prompt=f"Topic: {topic}\nWrite in: {LANG_NAME[primary_lang]}\n\nPassages:\n{passages}",
                       response_schema=CONTENT_SCHEMA, temperature=0.2, actor=actor)
    model = res["model"]
    primary = _clean(res["output"], ("title", "text", "caption", "image_alt_text", "audio_transcript"))
    by_id = {r["chunk_id"]: r for r in rows}
    used = [by_id[c] for c in dict.fromkeys(res["output"].get("used_chunk_ids") or []) if c in by_id] or rows

    versions = {primary_lang: (primary, "explain_v1")}
    for lang in languages[1:]:
        tr = llm.generate(workflow_id="education-generate", prompt_version="translate_v1",
                          system_prompt=TRANSLATE_SYSTEM, user_prompt=f"Translate into {LANG_NAME[lang]}:\n"
                          + "\n".join(f"{k}: {v}" for k, v in primary.items()),
                          response_schema=TRANSLATION_SCHEMA, temperature=0.1, actor=actor)
        versions[lang] = (_clean(tr["output"], tuple(TRANSLATION_SCHEMA["required"])), "translate_v1")

    slug = re.sub(r"[^a-z0-9]+", "_", topic.lower()).strip("_")[:40] or "topic"
    group = f"tg_{slug}_{uuid.uuid4().hex[:6]}"
    items = []
    with db.transaction() as cur:
        for lang in languages:
            v, prompt_version = versions[lang]
            cur.execute(
                """INSERT INTO education_content (topic, language, translation_group, title, text, caption,
                                                  image_url, image_alt_text, audio_url, audio_transcript,
                                                  review_status, requested_by, model, prompt_version)
                   VALUES (%s, %s, %s, %s, %s, %s, NULL, %s, NULL, %s, 'pending', %s, %s, %s)
                   RETURNING content_id""",
                (topic, lang, group, v["title"], v["text"], v["caption"], v["image_alt_text"],
                 v["audio_transcript"], actor, model, prompt_version),
            )
            content_id = cur.fetchone()["content_id"]
            for pos, r in enumerate(used, start=1):
                cur.execute("""INSERT INTO education_sources (content_id, document_id, chunk_id, page, passage_text,
                                                              position) VALUES (%s, %s, %s, %s, %s, %s)""",
                            (content_id, r["document_id"], r["chunk_id"], r["page"], r["text"], pos))
            items.append({"content_id": content_id, "language": lang, "review_status": "pending"})
    for item in items:
        log_audit_safe(actor=actor, action="education_generated", workflow_id="education-generate",
                       entity_type="education_content", entity_id=item["content_id"], model=model,
                       prompt_version=versions[item["language"]][1])
        if settings.EDUCATION_GENERATE_AUDIO:
            url = tts.synthesize_or_none(versions[item["language"]][0]["audio_transcript"], item["language"])
            if url:
                db.fetch_one("UPDATE education_content SET audio_url = %s WHERE content_id = %s RETURNING content_id",
                             (url, item["content_id"]))
    return {"items": items}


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
                "audio_transcript": c["audio_transcript"],
                "source_passages": [{"chunk_id": s["chunk_id"], "text": s["passage_text"],
                                     "source": knowledge.source_out(s)} for s in _sources(cur, c["content_id"])],
                "created_at": iso(c["created_at"]),
            })
    return {"items": items, "total": len(items)}
