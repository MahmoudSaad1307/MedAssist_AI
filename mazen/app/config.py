"""Settings come from environment variables or the .env file, never from the code (api-contract.md rule 8)."""

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str
    # Empty: the database is the service's own (docker-compose.yml loads sql/ into it). A name such as "mazen": the
    # database is shared (the team's), so every table lives in that Postgres schema and never meets the team's
    # tables of the same name (appointments, doctors, ...). The service creates and fills it the first time.
    database_schema: str = Field(default="", pattern=r"^([a-z_][a-z0-9_]*)?$")
    # The schema of the team's own tables (public) when sharing the team's database: its patients and doctors are
    # copied from there (app/team.py). Empty: only this service's demo patients and doctors.
    team_schema: str = Field(default="", pattern=r"^([a-z_][a-z0-9_]*)?$")
    medassist_key: str  # callers must send this in the X-MedAssist-Key header
    gateway_url: str  # where /api/llm, /api/tts and /api/audit live
    gateway_key: str = ""  # the key we send to the gateway
    run_jobs: bool = True  # the tests turn the scheduled jobs off


settings = Settings()
