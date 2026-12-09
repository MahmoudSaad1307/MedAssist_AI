"""Settings come from environment variables or the .env file, never from code."""

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_env: str = "local"  # local | staging | production
    database_url: str
    database_url_direct: str = ""  # direct Postgres URL for DDL/migrations (falls back to database_url)
    # Schema for Mazen's tables (e.g. "mazen") when sharing the team database.
    database_schema: str = Field(default="", pattern=r"^([a-z_][a-z0-9_]*)?$")
    # Schema of shared core clinic tables ("public").
    team_schema: str = Field(default="", pattern=r"^([a-z_][a-z0-9_]*)?$")
    medassist_key: str  # callers must send this in X-MedAssist-Key
    gateway_url: str  # where /internal-svc/* endpoints live
    gateway_key: str = ""  # key sent to the gateway's /internal-svc/* endpoints
    run_jobs: bool = True  # tests or multi-worker API pods set false when Phase 6 worker runs cron

    @property
    def is_production(self) -> bool:
        return self.app_env.strip().lower() in ("production", "prod")

    @property
    def effective_direct_database_url(self) -> str:
        return self.database_url_direct.strip() or self.database_url


settings = Settings()
