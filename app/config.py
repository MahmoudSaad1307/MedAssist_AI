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
    CHUNK_SIZE_CHARS: int = 1200
    CHUNK_OVERLAP_CHARS: int = 150

    # --- Education -------------------------------------------------------
    EDUCATION_GENERATE_AUDIO: bool = False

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
