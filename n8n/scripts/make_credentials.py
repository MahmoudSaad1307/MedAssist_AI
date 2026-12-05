#!/usr/bin/env python3
"""Generate local n8n credential-import JSON. Output is secret-bearing and git-ignored."""
import json
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "credentials.generated.json"

def required(name: str, default: str | None = None) -> str:
    value = os.getenv(name, default)
    if not value:
        raise SystemExit(f"Missing required environment variable: {name}")
    return value

credentials = [
    {
        "id": "d4b0c8c7-3d6f-4c5b-9f0e-2b8a1d7c0011",
        "name": "medassist-postgres",
        "type": "postgres",
        "data": {
            "host": required("POSTGRES_HOST", "postgres"),
            "database": required("POSTGRES_DB", "medassist"),
            "user": required("POSTGRES_USER", "medassist"),
            "password": required("POSTGRES_PASSWORD"),
            "port": int(required("POSTGRES_PORT", "5432")),
            "ssl": "disable",
            "sshTunnel": False,
        },
    },
    {
        "id": "a3e1b9f2-6c4d-4a80-9b2e-5f7d8c900022",
        "name": "medassist-webhook-key",
        "type": "httpHeaderAuth",
        "data": {
            "name": "X-MedAssist-Key",
            "value": required("MEDASSIST_WEBHOOK_KEY"),
        },
    },
]
OUT.write_text(json.dumps(credentials, indent=2) + "\n", encoding="utf-8")
os.chmod(OUT, 0o600)
print(f"Wrote {OUT.name} with {len(credentials)} credentials. UNTESTED n8n import format; file contains secrets and is git-ignored.")
