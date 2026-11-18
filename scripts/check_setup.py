"""Check that everything is configured, step by step, with a hint for each problem.

    python scripts/check_setup.py            # checks .env, database, Groq LLM, embeddings
    python scripts/check_setup.py --tts      # also tries text-to-speech (uses a few TTS characters)

Real API calls are tiny (a few tokens). Secrets are never printed.
"""
from __future__ import annotations

import argparse
import sys

import _bootstrap  # noqa: F401

OK, FAIL, WARN = "[ OK ]", "[FAIL]", "[WARN]"
problems = 0


def report(status: str, what: str, hint: str = "") -> None:
    global problems
    if status == FAIL:
        problems += 1
    print(f"{status} {what}")
    if hint:
        for line in hint.splitlines():
            print(f"       {line}")


def main(check_tts: bool) -> None:
    env_file = _bootstrap.ROOT / ".env"
    if not env_file.exists():
        report(FAIL, ".env file not found", "Run:  Copy-Item .env.example .env   then fill in the keys.")
        sys.exit(1)
    report(OK, ".env file found")

    from app.config import settings
    if not settings.MEDASSIST_API_KEY or settings.MEDASSIST_API_KEY.startswith("change-me"):
        report(FAIL, "MEDASSIST_API_KEY is not set", "Pick a long random value, e.g.\n"
               "python -c \"import secrets; print(secrets.token_urlsafe(32))\"")
    else:
        report(OK, "MEDASSIST_API_KEY is set")

    # ---------------------------------------------------------------- database
    import psycopg
    try:
        with psycopg.connect(settings.DATABASE_URL, connect_timeout=10) as conn:
            report(OK, "Connected to PostgreSQL")
            has_vector = conn.execute("SELECT 1 FROM pg_available_extensions WHERE name = 'vector'").fetchone()
            report(OK if has_vector else FAIL, "pgvector available on the server",
                   "" if has_vector else "Use the pgvector Docker image (docker compose up -d) or Neon.")
            try:
                conn.execute("SELECT 1 FROM schema_migrations LIMIT 1")
                n = conn.execute("SELECT count(*) FROM schema_migrations").fetchone()[0]
                report(OK, f"Migrations applied ({n})")
            except psycopg.errors.UndefinedTable:
                conn.rollback()
                report(FAIL, "Migrations not applied", "Run:  python scripts/migrate.py")
            try:
                n = conn.execute("SELECT count(*) FROM patients").fetchone()[0]
                report(OK if n else WARN, f"Demo data: {n} patients", "" if n else "Run:  python scripts/seed.py")
            except psycopg.errors.UndefinedTable:
                conn.rollback()
    except psycopg.OperationalError as exc:
        first = str(exc).strip().splitlines()[0]
        report(FAIL, "Cannot connect to PostgreSQL", f"{first}\nIs Docker Desktop running? (docker compose up -d)\n"
               "Is DATABASE_URL in .env correct?")

    # ---------------------------------------------------------------- Groq LLM
    from app.errors import ApiError
    from app.services import audit
    audit.log_audit_safe = lambda **kw: None  # do not need the DB for this check
    from app.providers import llm
    if not settings.llm_configured:
        report(FAIL, "GROQ_API_KEY is empty", "Create a key at https://console.groq.com/keys and paste it in .env")
    else:
        try:
            res = llm.generate(workflow_id="check-setup", prompt_version="check_v1",
                               system_prompt="Reply with JSON.", user_prompt='Return {"ok": true}',
                               response_schema={"type": "object", "additionalProperties": False,
                                                "properties": {"ok": {"type": "boolean"}}, "required": ["ok"]},
                               temperature=0, add_safety_rules=False)
            report(OK, f"Groq LLM works (model {res['model']}, {res['latency_ms']} ms)")
        except ApiError as exc:
            report(FAIL, f"Groq LLM call failed: {exc.message}",
                   "Check GROQ_API_KEY and LLM_MODEL (openai/gpt-oss-120b or openai/gpt-oss-20b).")

    # ---------------------------------------------------------------- embeddings
    from app.providers import embeddings
    if not settings.embeddings_configured:
        report(FAIL, "EMBEDDING_API_KEY is empty", "Get a key from https://jina.ai/embeddings (or Cohere) - see README.")
    else:
        try:
            vecs = embeddings.embed(["HbA1c test", "تحليل السكر التراكمي"], "passage", audit=False)
            report(OK, f"Embeddings work ({settings.EMBEDDING_PROVIDER}, {len(vecs[0])} dimensions)")
        except ApiError as exc:
            report(FAIL, f"Embedding call failed: {exc.message}",
                   "Check EMBEDDING_PROVIDER / EMBEDDING_API_KEY / EMBEDDING_MODEL / EMBEDDING_DIM.")

    # ---------------------------------------------------------------- TTS (optional)
    if check_tts:
        from app.providers import tts
        try:
            res = tts.synthesize("This is a MedAssist test.", "en")
            report(OK, f"Text-to-speech works ({res['duration_seconds']} s) -> {res['audio_url']}")
        except tts.TTSUnavailable as exc:
            report(WARN, f"Text-to-speech unavailable: {exc}",
                   "Optional. Accept the Orpheus model terms in the Groq console, or set TTS_ENABLED=false.\n"
                   "Education content still works: the transcript is always stored.")

    print()
    print("All good! Start the server with:  uvicorn app.main:app --reload" if problems == 0
          else f"{problems} problem(s) found. Fix them and run this check again.")
    sys.exit(1 if problems else 0)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--tts", action="store_true", help="also test text-to-speech")
    main(p.parse_args().tts)
