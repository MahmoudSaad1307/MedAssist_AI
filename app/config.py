"""Application settings, read from environment variables and the .env file.

Every secret (API keys, database password) comes from here. Nothing is hardcoded
in the rest of the code. See .env.example for the full list with explanations.
"""
from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ROOT = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(PROJECT_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    # --- App -------------------------------------------------------------
    APP_ENV: str = "development"
    LOG_LEVEL: str = "INFO"
    PUBLIC_BASE_URL: str = "http://127.0.0.1:8000"
    # Shared key every caller must send in the X-MedAssist-Key header (contract Part 2.2).
    MEDASSIST_API_KEY: str = ""
    APP_TIMEZONE: str = "Africa/Cairo"

    # --- Database --------------------------------------------------------
    DATABASE_URL: str = "postgresql://postgres:postgres@localhost:5433/medassist"
    TEST_DATABASE_URL: str = ""
    DB_POOL_MIN: int = 1
    DB_POOL_MAX: int = 10

    # --- LLM: Groq GPT-OSS ----------------------------------------------
    GROQ_API_KEY: str = ""
    GROQ_BASE_URL: str = "https://api.groq.com/openai/v1"
    LLM_MODEL: str = "openai/gpt-oss-120b"
    LLM_REASONING_EFFORT: str = "low"  # low | medium | high (GPT-OSS only)
    LLM_TIMEOUT_SECONDS: float = 60.0
    LLM_MAX_INPUT_CHARS: int = 24000
    LLM_MAX_OUTPUT_TOKENS: int = 4096
    # Rate limits (429) and short provider outages (5xx, timeouts) are retried with backoff.
    # Groq's free tier has a small tokens-per-minute limit, so bursts (like the evaluation) hit 429.
    PROVIDER_MAX_RETRIES: int = 3
    PROVIDER_RETRY_MAX_WAIT_SECONDS: float = 20.0

    # --- Embeddings (multilingual) --------------------------------------
    EMBEDDING_PROVIDER: str = "jina"  # jina | cohere | openai
    EMBEDDING_API_KEY: str = ""
    EMBEDDING_MODEL: str = "jina-embeddings-v3"
    EMBEDDING_DIM: int = 1024
    EMBEDDING_BASE_URL: str = ""  # only for EMBEDDING_PROVIDER=openai (any OpenAI-compatible host)
    EMBEDDING_TIMEOUT_SECONDS: float = 60.0

    # --- Speech (Groq) ---------------------------------------------------
    TTS_ENABLED: bool = True
    TTS_MODEL_EN: str = "canopylabs/orpheus-v1-english"
    TTS_VOICE_EN: str = "troy"
    TTS_MODEL_AR: str = "canopylabs/orpheus-arabic-saudi"
    TTS_VOICE_AR: str = "noura"
    STT_MODEL: str = "whisper-large-v3-turbo"

    # --- RAG -------------------------------------------------------------
    RAG_MIN_SCORE: float = 0.40
    RAG_HIGH_CUTOFF: float = 0.75
    RAG_MEDIUM_CUTOFF: float = 0.50
    # Team plan: about 500 tokens per passage with 50 tokens of overlap.
    # 1 token is about 4 characters of English (less for Arabic), so 2000 / 200 characters.
    CHUNK_SIZE_CHARS: int = 2000
    CHUNK_OVERLAP_CHARS: int = 200

    # --- Education -------------------------------------------------------
    EDUCATION_GENERATE_AUDIO: bool = True    # spoken version of every item (needs TTS_ENABLED + GROQ_API_KEY)
    EDUCATION_GENERATE_IMAGE: bool = True    # illustrated card (SVG) for every item, no external service
    EDUCATION_SAFETY_RETRY: bool = True      # rewrite once when the text contains dosing / diagnosis wording
    EDUCATION_FALLBACK_ENABLED: bool = True  # AI down -> extractive draft built from the sources, for a doctor

    # --- Cost estimate (USD per 1M tokens; check the provider's price page, used by GET /api/metrics) ---
    LLM_PRICE_INPUT_PER_M: float = 0.15
    LLM_PRICE_OUTPUT_PER_M: float = 0.75
    EMBEDDING_PRICE_PER_M_TOKENS: float = 0.02
    TTS_PRICE_PER_M_CHARS: float = 22.0

    # --- Storage / files -------------------------------------------------
    STORAGE_DIR: str = "storage"
    MAX_UPLOAD_MB: int = 25

    # --- Scheduler (replaces n8n Schedule Trigger) -----------------------
    SCHEDULER_ENABLED: bool = True
    SCHEDULER_INTERVAL_SECONDS: int = 60

    @property
    def storage_path(self) -> Path:
        p = Path(self.STORAGE_DIR)
        return p if p.is_absolute() else PROJECT_ROOT / p

    @property
    def llm_configured(self) -> bool:
        return bool(self.GROQ_API_KEY.strip())

    @property
    def embeddings_configured(self) -> bool:
        return bool(self.EMBEDDING_API_KEY.strip())


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
