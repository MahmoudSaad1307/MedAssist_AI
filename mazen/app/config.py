"""Settings come from environment variables or the .env file, never from the code (api-contract.md rule 8)."""

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str
    medassist_key: str  # callers must send this in the X-MedAssist-Key header
    gateway_url: str  # where /api/llm, /api/tts and /api/audit live
    gateway_key: str = ""  # the key we send to the gateway
    run_jobs: bool = True  # the tests turn the scheduled jobs off


settings = Settings()
