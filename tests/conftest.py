"""Test setup.

* Unit tests run anywhere.
* API tests need a PostgreSQL+pgvector database named in TEST_DATABASE_URL (.env).
  That database is WIPED and rebuilt at the start of every test run, so never point it
  at data you care about. The URL must contain the word "test" as a safety check.
* All AI providers are replaced by deterministic fakes (tests/fakes.py): no keys, no internet.
"""
from __future__ import annotations

import sys
import time
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "scripts"))

from app.config import settings  # noqa: E402
from tests import fakes  # noqa: E402

API_KEY = "test-key-123"
TEST_DB = settings.TEST_DATABASE_URL

# Configure the app for tests BEFORE it starts (settings is a mutable singleton).
settings.MEDASSIST_API_KEY = API_KEY
settings.GROQ_API_KEY = "fake-groq-key"
settings.EMBEDDING_API_KEY = "fake-embedding-key"
settings.TTS_ENABLED = True
settings.SCHEDULER_ENABLED = False
settings.RAG_MIN_SCORE = 0.15  # the fake bag-of-words embedder gives lower scores than a real model
settings.PUBLIC_BASE_URL = "http://testserver"
if TEST_DB:
    settings.DATABASE_URL = TEST_DB


from app.providers import embeddings as _emb, llm as _llm, stt as _stt, tts as _tts  # noqa: E402

# The real provider functions, kept so tests/test_providers_http.py can test them with a mock transport.
REAL = {"chat": _llm._chat_completion, "embed": _emb._embed_raw, "tts": _tts._tts_raw,
        "stt": _stt._transcribe_raw}


@pytest.fixture(autouse=True)
def fake_providers(monkeypatch):
    from app.providers import embeddings, llm, stt, tts
    fake_llm = fakes.FakeLLM()
    monkeypatch.setattr(llm, "_chat_completion", fake_llm)
    monkeypatch.setattr(embeddings, "_embed_raw", fakes.fake_embed_raw)
    monkeypatch.setattr(tts, "_tts_raw", fakes.fake_tts_raw)
    monkeypatch.setattr(stt, "_transcribe_raw", fakes.fake_transcribe_raw)
    from app.providers import retry
    monkeypatch.setattr(retry, "sleep", lambda secs: None)  # provider retries must not slow the tests
    from app.services import knowledge
    knowledge.clear_query_cache()  # each test sees the embedder it patched, not a vector cached by another test
    return fake_llm


@pytest.fixture(scope="session")
def storage_dir(tmp_path_factory):
    path = tmp_path_factory.mktemp("storage")
    settings.STORAGE_DIR = str(path)
    return path


@pytest.fixture(scope="session")
def database(storage_dir):
    if not TEST_DB:
        pytest.skip("TEST_DATABASE_URL is not set in .env - API tests skipped (see README 'Run the tests')")
    if "test" not in TEST_DB.rsplit("/", 1)[-1].lower():
        pytest.exit("Refusing to run: TEST_DATABASE_URL database name must contain 'test' (it gets wiped).")
    import migrate
    import reset_db
    import seed
    import psycopg
    try:
        reset_db.reset(TEST_DB)
    except psycopg.OperationalError as exc:
        pytest.skip(f"Test database unreachable: {str(exc).splitlines()[0]}")
    migrate.run(TEST_DB, quiet=True)
    seed.run(TEST_DB, embed=False, quiet=True)
    return TEST_DB


@pytest.fixture(scope="session")
def app_client(database):
    from fastapi.testclient import TestClient
    from app.main import app
    with TestClient(app) as client:
        client.headers.update({"X-MedAssist-Key": API_KEY})
        yield client


@pytest.fixture
def client(app_client, fake_providers):
    """Per-test handle (fakes are installed per test by the autouse fixture)."""
    return app_client


@pytest.fixture
def anon_client(database):
    from fastapi.testclient import TestClient
    from app.main import app
    return TestClient(app)


def wait_for(fn, timeout=10.0, interval=0.1):
    """Poll fn() until it returns a truthy value (used for background ingestion)."""
    end = time.time() + timeout
    while time.time() < end:
        value = fn()
        if value:
            return value
        time.sleep(interval)
    raise AssertionError("timed out waiting for condition")
