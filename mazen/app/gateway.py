"""The only code that talks to the gateway (api-contract.md Part 5).

    llm()          POST /api/llm              every AI call. The gateway writes the audit record for these itself.
    tts()          POST /api/tts              text to speech for audio reminders
    audit()        POST /api/audit            important actions that are not AI: bookings, cancellations, ...
    get_patient()  GET  /api/patients/{id}    look up a patient when TEAM_SCHEMA is unavailable

Locally GATEWAY_URL points at gateway_stub; later it points at the real gateway. Nothing else changes.
"""

import logging
from urllib.parse import quote

import httpx

from app.config import settings
from app.errors import AppError

log = logging.getLogger(__name__)

http = httpx.Client(
    base_url=settings.gateway_url,
    headers={"X-MedAssist-Key": settings.gateway_key},
    timeout=30,
)


def _gateway_error_detail(response: httpx.Response) -> str:
    try:
        body = response.json()
        code = body.get("code") or ""
        error = body.get("error") or ""
        return f"{code}: {error}".strip(": ") or f"HTTP {response.status_code}"
    except ValueError:
        return f"HTTP {response.status_code}"


def llm(
    workflow_id: str,
    prompt_version: str,
    system_prompt: str,
    user_prompt: str,
    response_schema: dict,
    temperature: float = 0.2,
) -> dict:
    """Ask the AI and return its answer, shaped by response_schema.

    Raises AppError 502 AI_INVALID_OUTPUT or 503 AI_UNAVAILABLE, which the endpoint passes on as-is.
    """
    request = {
        "workflow_id": workflow_id,
        "prompt_version": prompt_version,
        "system_prompt": system_prompt,
        "user_prompt": user_prompt,
        "response_schema": response_schema,
        "temperature": temperature,
    }
    for attempt in (1, 2):  # if the AI is down, try once more (Definition of Done: "one retry")
        try:
            response = http.post("/api/llm", json=request)
        except httpx.TransportError as exc:  # could not connect, or it timed out
            log.warning("AI call to %s failed to connect (attempt %s: %s)", workflow_id, attempt, type(exc).__name__)
            continue
        if response.status_code == 200:
            return response.json()["output"]
        if response.status_code == 502:  # the gateway already retried once, so we stop here
            raise AppError(502, "AI_INVALID_OUTPUT", "AI answer was not valid")
        if response.status_code not in (503, 504):
            log.error(
                "Gateway refused the AI call for %s with status %s (%s)",
                workflow_id,
                response.status_code,
                _gateway_error_detail(response),
            )
            raise AppError(500, "INTERNAL_ERROR", "Unexpected failure")
        log.warning(
            "AI is unavailable for %s (attempt %s: %s)",
            workflow_id,
            attempt,
            _gateway_error_detail(response),
        )
    raise AppError(503, "AI_UNAVAILABLE", "AI service is unavailable")


def tts(text: str, language: str) -> str | None:
    """Turn text into audio and return its URL, or None if text to speech is down.

    The text itself is the transcript, so the caller must keep it.
    """
    try:
        response = http.post("/api/tts", json={"text": text, "language": language, "voice": None, "speed": 1.0})
    except httpx.TransportError:
        response = None
    if response is None or response.status_code != 200:
        log.warning("Text to speech is unavailable")
        return None
    return response.json()["audio_url"]


def audit(actor: str, action: str, workflow_id: str, entity_type: str, entity_id: str) -> None:
    """Write an audit record. Ids only, never health details.

    If it fails we log it, but the patient's action still goes through (api-contract.md 5.5).
    """
    record = {
        "actor": actor,
        "action": action,
        "workflow_id": workflow_id,
        "entity_type": entity_type,
        "entity_id": entity_id,
        "model": None,
        "prompt_version": None,
    }
    try:
        http.post("/api/audit", json=record).raise_for_status()
    except httpx.HTTPError:
        log.error("Audit record failed: %s on %s %s", action, entity_type, entity_id)


def get_patient(patient_id: str) -> dict | None:
    """Look up a patient in the gateway when the team's table isn't shared directly.

    Returns the gateway's patient dict, or None when the gateway answers 404.
    Transport errors and non-404 failures raise 503 so an outage is never mistaken for an unknown patient.
    """
    try:
        response = http.get(f"/api/patients/{quote(patient_id, safe='')}")
    except httpx.TransportError as exc:
        log.warning("Gateway patient lookup failed to connect (%s)", type(exc).__name__)
        raise AppError(503, "INTERNAL_ERROR", "Patient directory is unavailable") from None
    if response.status_code == 200:
        data = response.json()
        if isinstance(data, dict) and data.get("patient_id") and data.get("full_name"):
            return data
        log.error("Gateway returned unexpected patient payload for %s", patient_id)
        raise AppError(503, "INTERNAL_ERROR", "Patient directory is unavailable")
    if response.status_code == 404:
        return None
    log.error(
        "Gateway refused patient lookup for %s with status %s (%s)",
        patient_id,
        response.status_code,
        _gateway_error_detail(response),
    )
    raise AppError(503, "INTERNAL_ERROR", "Patient directory is unavailable")
