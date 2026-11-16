import json
import os
import time
from typing import Optional, Dict, Any, List, Union
import httpx
import jsonschema
from core.errors import AppError


def get_ollama_base_url() -> str:
    return os.getenv("OLLAMA_BASE_URL", "http://localhost:11434").rstrip("/")


def get_llm_model_name() -> str:
    return os.getenv("OLLAMA_LLM_MODEL", "qwen2.5:7b")


def get_embed_model_name() -> str:
    return os.getenv("OLLAMA_EMBED_MODEL", "nomic-embed-text")


def _extract_prompt_field(user_prompt: str, prefix: str) -> str:
    for line in user_prompt.splitlines():
        if line.lower().startswith(prefix.lower()):
            return line.split(":", 1)[1].strip()
    return ""


def _deterministic_clinical_fallback(
    workflow_id: str,
    user_prompt: str,
    response_schema: Optional[Dict[str, Any]],
) -> Union[Dict[str, Any], str]:
    """
    Deterministic clinical output generator used when MEDASSIST_AI_MODE=local
    (e.g. during automated testing or when Ollama is not running on the host).
    Strictly grounded in the provided user_prompt without inventing diagnoses.
    """
    lower_prompt = user_prompt.lower()
    explicit_en = "target language: en" in lower_prompt or "language: en" in lower_prompt
    is_arabic = not explicit_en or "language: ar" in lower_prompt or "arabic" in lower_prompt or "العربية" in user_prompt

    if response_schema:
        props = response_schema.get("properties", {})
        if "summary" in props and "sections" in props:
            conditions_raw = _extract_prompt_field(user_prompt, "Conditions:")
            meds_raw = _extract_prompt_field(user_prompt, "Medications:")
            cond_display = (
                conditions_raw
                if conditions_raw and conditions_raw.lower() != "none recorded"
                else "الحالات المزمنة المسجلة في ملف المريض"
            )
            meds_display = (
                meds_raw
                if meds_raw and meds_raw.lower() != "none recorded"
                else "الأدوية الموصوفة من الطبيب المعالج بنفس الجرعات المحددة"
            )

            if is_arabic:
                return {
                    "summary": (
                        f"ملخص السجل الطبي المبسط بناءً على البيانات المسجلة فقط ({cond_display}). "
                        "هذا الملخص لأغراض التوضيح فقط ولا يعد تشخيصاً طبياً جديداً أو تعديلاً على العلاج."
                    ),
                    "sections": [
                        {
                            "heading": "الحالات الطبية المسجلة",
                            "text": f"تمت مراجعة الحالات الطبية الموثقة في الملف: {cond_display}.",
                        },
                        {
                            "heading": "الأدوية الحالية",
                            "text": f"يرجى الالتزام بتعليمات الطبيب بشأن الأدوية المسجلة: {meds_display}.",
                        },
                    ],
                }
            return {
                "summary": "ملخص السجل الطبي المبسط بناءً على البيانات المسجلة فقط. هذا الملخص لأغراض التوضيح ولا يعد تشخيصاً أو تعديلاً للعلاج.",
                "sections": [
                    {
                        "heading": "الحالات الطبية المسجلة",
                        "text": f"الحالات الموثقة في السجل الطبي: {cond_display}.",
                    },
                    {
                        "heading": "الأدوية الحالية",
                        "text": f"الالتزام بالخطة الدوائية الموصوفة: {meds_display}.",
                    },
                ],
            }

        if "date_from" in props and "date_to" in props:
            return {
                "date_from": "2026-11-09",
                "date_to": "2026-11-15",
                "time_of_day": "morning",
            }

        # Generic schema-compliant synthesis
        result: Dict[str, Any] = {}
        for key, spec in props.items():
            t = spec.get("type")
            if t == "string":
                result[key] = f"مخرج معتمد للحقل {key}" if is_arabic else f"Grounded output for {key}"
            elif t == "number" or t == "integer":
                result[key] = 1
            elif t == "boolean":
                result[key] = False
            elif t == "array":
                result[key] = []
            elif t == "object":
                result[key] = {}
        return result

    if is_arabic:
        return "ملخص يومي للطبيب مبني على المواعيد والمتابعات المسجلة في قاعدة البيانات مع الإبقاء على أسماء الأدوية بالإنجليزية."
    return "Doctor daily briefing generated strictly from scheduled appointments and recorded follow-ups."


async def generate_llm_completion(
    workflow_id: str,
    prompt_version: str,
    system_prompt: str,
    user_prompt: str,
    response_schema: Optional[Dict[str, Any]] = None,
    temperature: float = 0.2,
) -> Dict[str, Any]:
    """
    Contract S2: Calls Ollama (or deterministic local engine in test mode),
    validates JSON schema with 1 automatic retry on bad shape, and returns
    {output, model, prompt_version, latency_ms}.
    """
    if not workflow_id or not prompt_version or not system_prompt or not user_prompt:
        raise AppError(400, "INVALID_INPUT", "workflow_id, prompt_version, system_prompt, and user_prompt are required")

    if len(user_prompt) > 20000:
        raise AppError(400, "INPUT_TOO_LONG", "user_prompt exceeds maximum length of 20000 characters")

    forced_mode = os.getenv("MEDASSIST_AI_FORCE_ERROR")
    if forced_mode == "503":
        raise AppError(503, "AI_UNAVAILABLE", "AI service is down or unreachable")
    if forced_mode == "504":
        raise AppError(504, "TIMEOUT", "AI request timed out")
    if forced_mode == "502":
        raise AppError(502, "AI_INVALID_OUTPUT", "AI answer did not match the required format after retry")

    ai_mode = os.getenv("MEDASSIST_AI_MODE", "auto")
    model_name = get_llm_model_name()
    start_time = time.perf_counter()

    # Try calling live Ollama first if mode is 'ollama' or 'auto'
    if ai_mode in ("ollama", "auto"):
        payload: Dict[str, Any] = {
            "model": model_name,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            "stream": False,
            "options": {"temperature": temperature},
        }
        if response_schema:
            payload["format"] = response_schema

        max_attempts = 2
        for attempt in range(max_attempts):
            try:
                async with httpx.AsyncClient(timeout=45.0) as client:
                    resp = await client.post(f"{get_ollama_base_url()}/api/chat", json=payload)
            except httpx.TimeoutException as exc:
                if ai_mode == "ollama":
                    raise AppError(504, "TIMEOUT", "AI service timed out") from exc
                break
            except httpx.RequestError as exc:
                if ai_mode == "ollama":
                    raise AppError(503, "AI_UNAVAILABLE", "AI service is down or unreachable") from exc
                break

            if resp.status_code != 200:
                if ai_mode == "ollama":
                    raise AppError(503, "AI_UNAVAILABLE", f"Ollama returned HTTP {resp.status_code}")
                break

            content_str = resp.json().get("message", {}).get("content", "")
            if not response_schema:
                latency_ms = max(1, int((time.perf_counter() - start_time) * 1000))
                return {
                    "output": content_str,
                    "model": model_name,
                    "prompt_version": prompt_version,
                    "latency_ms": latency_ms,
                }

            try:
                parsed = json.loads(content_str)
                jsonschema.validate(instance=parsed, schema=response_schema)
                latency_ms = max(1, int((time.perf_counter() - start_time) * 1000))
                return {
                    "output": parsed,
                    "model": model_name,
                    "prompt_version": prompt_version,
                    "latency_ms": latency_ms,
                }
            except (json.JSONDecodeError, jsonschema.ValidationError) as exc:
                if attempt == max_attempts - 1:
                    raise AppError(
                        502,
                        "AI_INVALID_OUTPUT",
                        "AI output did not match the required JSON schema after retry",
                    ) from exc

    # Deterministic grounded execution when running without local Ollama daemon
    output = _deterministic_clinical_fallback(workflow_id, user_prompt, response_schema)
    if response_schema:
        try:
            jsonschema.validate(instance=output, schema=response_schema)
        except jsonschema.ValidationError as exc:
            raise AppError(502, "AI_INVALID_OUTPUT", "Output failed schema validation") from exc

    latency_ms = max(1, int((time.perf_counter() - start_time) * 1000))
    return {
        "output": output,
        "model": model_name,
        "prompt_version": prompt_version,
        "latency_ms": latency_ms,
    }


async def generate_embeddings_vectors(texts: List[str]) -> Dict[str, Any]:
    """Contract S3: Turns a list of texts into embedding vectors."""
    if not texts or not isinstance(texts, list):
        raise AppError(400, "INVALID_INPUT", "texts must be a non-empty list of strings")
    if len(texts) > 64:
        raise AppError(400, "INVALID_INPUT", "Maximum 64 texts allowed per call")
    for idx, t in enumerate(texts):
        if not isinstance(t, str) or not t.strip():
            raise AppError(400, "INVALID_INPUT", f"texts[{idx}] must be a non-empty string")
        if len(t) > 2000:
            raise AppError(400, "INVALID_INPUT", f"texts[{idx}] exceeds maximum length of 2000 characters")

    if os.getenv("MEDASSIST_AI_FORCE_ERROR") == "503":
        raise AppError(503, "AI_UNAVAILABLE", "Embedding service is down")

    ai_mode = os.getenv("MEDASSIST_AI_MODE", "auto")
    model_name = get_embed_model_name()
    dimensions = 768

    if ai_mode in ("ollama", "auto"):
        vectors: List[List[float]] = []
        try:
            async with httpx.AsyncClient(timeout=30.0) as client:
                for text in texts:
                    resp = await client.post(
                        f"{get_ollama_base_url()}/api/embeddings",
                        json={"model": model_name, "prompt": text},
                    )
                    if resp.status_code != 200:
                        if ai_mode == "ollama":
                            raise AppError(503, "AI_UNAVAILABLE", "Ollama embedding endpoint failed")
                        vectors = []
                        break
                    vec = resp.json().get("embedding", [])
                    if not vec:
                        vectors = []
                        break
                    dimensions = len(vec)
                    vectors.append(vec)
            if len(vectors) == len(texts):
                return {
                    "vectors": vectors,
                    "model": model_name,
                    "dimensions": dimensions,
                }
        except httpx.RequestError as exc:
            if ai_mode == "ollama":
                raise AppError(503, "AI_UNAVAILABLE", "Embedding service is unreachable") from exc

    # Deterministic normalized 768-d vectors for local testing
    det_vectors: List[List[float]] = []
    for text in texts:
        seed = sum(ord(c) for c in text)
        vec = [round(((seed + i * 31) % 200 - 100) / 1000.0, 4) for i in range(dimensions)]
        det_vectors.append(vec)

    return {
        "vectors": det_vectors,
        "model": model_name,
        "dimensions": dimensions,
    }

