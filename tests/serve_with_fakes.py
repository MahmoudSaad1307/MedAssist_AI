"""Run the API with the deterministic FAKE AI providers (no keys, no internet).

    python tests/serve_with_fakes.py            # http://127.0.0.1:8000, uses DATABASE_URL from .env

For trying the Postman collection / demo flow without spending API credits. Answers are fake
text, so never use this for evaluation of AI quality.
"""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import uvicorn  # noqa: E402

from app.config import settings  # noqa: E402
from app.providers import embeddings, llm, stt, tts  # noqa: E402
from tests import fakes  # noqa: E402

settings.GROQ_API_KEY = settings.GROQ_API_KEY or "fake-groq-key"
settings.EMBEDDING_API_KEY = settings.EMBEDDING_API_KEY or "fake-embedding-key"
settings.RAG_MIN_SCORE = 0.15
settings.SCHEDULER_ENABLED = False
llm._chat_completion = fakes.FakeLLM()
embeddings._embed_raw = fakes.fake_embed_raw
tts._tts_raw = fakes.fake_tts_raw
stt._transcribe_raw = fakes.fake_transcribe_raw

if __name__ == "__main__":
    from app.main import app
    uvicorn.run(app, host="127.0.0.1", port=8000, log_level="warning")
