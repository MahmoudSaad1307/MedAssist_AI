"""Typed gateway configuration backed by pydantic-settings."""
from __future__ import annotations

import json
import os
from typing import Annotated, List, Literal, Mapping, Optional

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

PUBLIC_DEFAULT_KEY = "dev_local_gateway_key_secret_123"
MIN_WEBHOOK_KEY_LENGTH = 24
MIN_JWT_SECRET_LENGTH = 32


def _parse_bool(value: object, default: bool = False) -> bool:
    if isinstance(value, bool):
        return value
    if value is None:
        return default
    raw = str(value).strip().lower()
    if raw in {"1", "true", "yes", "on"}:
        return True
    if raw in {"0", "false", "no", "off", ""}:
        return False
    return default


def _parse_origins(raw: object) -> List[str]:
    if raw is None:
        return ["http://localhost:3000", "http://127.0.0.1:3000"]
    if isinstance(raw, list):
        return [str(item).strip().rstrip("/") for item in raw if str(item).strip()]
    text = str(raw).strip()
    if not text:
        return []
    if text.startswith("["):
        try:
            loaded = json.loads(text)
            if isinstance(loaded, list):
                return [str(item).strip().rstrip("/") for item in loaded if str(item).strip()]
        except Exception:
            pass
    return [part.strip().rstrip("/") for part in text.split(",") if part.strip()]


class GatewaySettings(BaseSettings):
    """Central typed configuration for MedAssist Gateway."""

    model_config = SettingsConfigDict(extra="ignore", populate_by_name=True)

    env: Literal["local", "staging", "production"] = "local"
    render: bool = False

    # Networking & CORS
    gateway_base_url: str = "http://localhost:8000"
    cors_origins: Annotated[List[str], NoDecode] = Field(
        default_factory=lambda: ["http://localhost:3000", "http://127.0.0.1:3000"]
    )

    # Database
    database_url: str = ""

    # Authentication & internal service secrets
    jwt_secret: SecretStr = SecretStr("")
    internal_service_key: SecretStr = SecretStr("")
    webhook_key: SecretStr = SecretStr("")
    cookie_secure: bool = False
    access_token_expire_seconds: int = 900
    refresh_token_expire_seconds: int = 604800

    # Password-protected internal console
    console_password_hash: SecretStr = SecretStr("")
    console_totp_secret: SecretStr = SecretStr("")

    # Storage
    storage_mode: Literal["auto", "memory", "supabase"] = "auto"
    supabase_url: str = ""
    supabase_service_role_key: SecretStr = SecretStr("")
    supabase_storage_bucket: str = "medassist-files"
    supabase_phi_bucket: str = "medassist-phi"
    supabase_public_bucket: str = "medassist-public"

    # Microservices & AI modes
    mazen_service_url: str = ""
    mazen_service_key: SecretStr = SecretStr("")
    ai_mode: str = "auto"
    tts_mode: str = "auto"
    knowledge_mode: str = "auto"
    ai_force_error: str = ""
    tts_force_down: bool = False

    # Providers
    llm_api_key: SecretStr = SecretStr("")
    llm_base_url: str = "https://api.groq.com/openai/v1"
    model_name: str = "openai/gpt-oss-120b"
    embedding_provider: str = "jina"
    embedding_api_key: SecretStr = SecretStr("")
    embedding_model: str = "jina-embeddings-v3"
    gemini_api_key: SecretStr = SecretStr("")

    @field_validator("env", mode="before")
    @classmethod
    def normalize_env(cls, value: object) -> str:
        raw = str(value or "local").strip().lower()
        if raw in {"prod", "production"}:
            return "production"
        if raw in {"staging", "stage"}:
            return "staging"
        return "local"

    @field_validator("storage_mode", mode="before")
    @classmethod
    def normalize_storage_mode(cls, value: object) -> str:
        raw = str(value or "auto").strip().lower()
        return raw if raw in {"auto", "memory", "supabase"} else "auto"

    @field_validator("cors_origins", mode="before")
    @classmethod
    def parse_cors(cls, value: object) -> List[str]:
        return _parse_origins(value)

    @property
    def is_production(self) -> bool:
        return self.env == "production" or self.render

    @property
    def effective_service_key(self) -> str:
        return (
            self.internal_service_key.get_secret_value().strip()
            or self.webhook_key.get_secret_value().strip()
            or ("" if self.is_production else PUBLIC_DEFAULT_KEY)
        )

    @property
    def effective_jwt_secret(self) -> str:
        raw = self.jwt_secret.get_secret_value().strip()
        if raw:
            return raw
        return "" if self.is_production else (self.effective_service_key or PUBLIC_DEFAULT_KEY)


def load_settings(env: Optional[Mapping[str, str]] = None) -> GatewaySettings:
    """Build settings dynamically from the supplied mapping (or os.environ)."""
    source = env if env is not None else os.environ
    cors_raw = source.get("CORS_ORIGINS")
    return GatewaySettings(
        env=source.get("MEDASSIST_ENV", "local"),
        render=_parse_bool(source.get("RENDER"), default=False),
        gateway_base_url=(source.get("GATEWAY_BASE_URL") or "http://localhost:8000").strip().rstrip("/"),
        cors_origins=cors_raw if cors_raw is not None else ["http://localhost:3000", "http://127.0.0.1:3000"],
        database_url=(source.get("DATABASE_URL") or "").strip(),
        jwt_secret=SecretStr((source.get("MEDASSIST_JWT_SECRET") or "").strip()),
        internal_service_key=SecretStr((source.get("MEDASSIST_INTERNAL_SERVICE_KEY") or "").strip()),
        webhook_key=SecretStr((source.get("MEDASSIST_WEBHOOK_KEY") or "").strip()),
        cookie_secure=_parse_bool(source.get("COOKIE_SECURE"), default=False),
        access_token_expire_seconds=int(source.get("ACCESS_TOKEN_EXPIRE_SECONDS") or 900),
        refresh_token_expire_seconds=int(source.get("REFRESH_TOKEN_EXPIRE_SECONDS") or 604800),
        console_password_hash=SecretStr((source.get("INTERNAL_CONSOLE_PASSWORD_HASH") or "").strip()),
        console_totp_secret=SecretStr((source.get("INTERNAL_CONSOLE_TOTP_SECRET") or "").strip()),
        storage_mode=source.get("MEDASSIST_STORAGE_MODE", "auto"),
        supabase_url=(source.get("SUPABASE_URL") or "").strip().rstrip("/"),
        supabase_service_role_key=SecretStr((source.get("SUPABASE_SERVICE_ROLE_KEY") or "").strip()),
        supabase_storage_bucket=(source.get("SUPABASE_STORAGE_BUCKET") or "medassist-files").strip(),
        supabase_phi_bucket=(source.get("SUPABASE_PHI_BUCKET") or "medassist-phi").strip(),
        supabase_public_bucket=(source.get("SUPABASE_PUBLIC_BUCKET") or "medassist-public").strip(),
        mazen_service_url=(source.get("MAZEN_SERVICE_URL") or "").strip().rstrip("/"),
        mazen_service_key=SecretStr((source.get("MAZEN_SERVICE_KEY") or "").strip()),
        ai_mode=(source.get("MEDASSIST_AI_MODE") or "auto").strip().lower(),
        tts_mode=(source.get("MEDASSIST_TTS_MODE") or "auto").strip().lower(),
        knowledge_mode=(source.get("MEDASSIST_KNOWLEDGE_MODE") or "auto").strip().lower(),
        ai_force_error=(source.get("MEDASSIST_AI_FORCE_ERROR") or "").strip(),
        tts_force_down=_parse_bool(source.get("MEDASSIST_TTS_FORCE_DOWN"), default=False),
        llm_api_key=SecretStr((source.get("LLM_API_KEY") or source.get("GROQ_API_KEY") or "").strip()),
        llm_base_url=(source.get("LLM_BASE_URL") or source.get("GROQ_BASE_URL") or "https://api.groq.com/openai/v1").strip().rstrip("/"),
        model_name=(source.get("MODEL_NAME") or source.get("LLM_MODEL") or "openai/gpt-oss-120b").strip(),
        embedding_provider=(source.get("EMBEDDING_PROVIDER") or "jina").strip().lower(),
        embedding_api_key=SecretStr((source.get("EMBEDDING_API_KEY") or "").strip()),
        embedding_model=(source.get("EMBEDDING_MODEL") or "jina-embeddings-v3").strip(),
        gemini_api_key=SecretStr((source.get("GEMINI_API_KEY") or source.get("GOOGLE_API_KEY") or "").strip()),
    )
