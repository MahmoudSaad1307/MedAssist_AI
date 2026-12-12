import asyncio
import json
import logging
import os
import re
import time
from typing import Optional, Dict, Any, List, Tuple, Union
import httpx
import jsonschema
from core.errors import AppError

logger = logging.getLogger("medassist.llm")

MAX_RATE_LIMIT_WAIT_SECONDS = 10.0
DEFAULT_LLM_BASE_URL = "https://api.groq.com/openai/v1"
DEFAULT_CLOUD_MODEL = "openai/gpt-oss-120b"


def _log_llm(message: str) -> None:
    logger.warning(message)
    print(f"[llm] {message}", flush=True)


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
            from datetime import date, timedelta
            from core.time import CAIRO_TZ
            from datetime import datetime

            today = datetime.now(CAIRO_TZ).date()
            days_until_sat = (5 - today.weekday()) % 7 or 7
            start = today + timedelta(days=days_until_sat)
            end = start + timedelta(days=6)
            return {
                "date_from": start.isoformat(),
                "date_to": end.isoformat(),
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

    if workflow_id == "daily-doctor-briefing":
        doc_name = _extract_prompt_field(user_prompt, "Doctor:") or "الطبيب"
        apts_count = _extract_prompt_field(user_prompt, "Appointments:") or "0"
        pending_count = _extract_prompt_field(user_prompt, "Pending Reviews:") or "0"
        meds_raw = _extract_prompt_field(user_prompt, "Medications:")
        if is_arabic:
            med_sentence = (
                f" يرجى مراجعة خطط الأدوية المجدولة ({meds_raw})."
                if meds_raw and meds_raw.lower() != "none"
                else ""
            )
            return (
                f"صباح الخير {doc_name}. "
                f"لديك اليوم {apts_count} مواعيد مجدولة في العيادة، "
                f"وعدد {pending_count} مسودات ذكاء اصطناعي بانتظار المراجعة والاعتماد."
                f"{med_sentence}"
            )
        med_sentence = (
            f" Please review active medication plans ({meds_raw})."
            if meds_raw and meds_raw.lower() != "none"
            else ""
        )
        return (
            f"Good morning {doc_name}. "
            f"You have {apts_count} scheduled appointments today and "
            f"{pending_count} AI summary drafts awaiting your clinical review."
            f"{med_sentence}"
        )

    if is_arabic:
        return "ملخص يومي للطبيب مبني على المواعيد والمتابعات المسجلة في قاعدة البيانات مع الإبقاء على أسماء الأدوية بالإنجليزية."
    return "Doctor daily briefing generated strictly from scheduled appointments and recorded follow-ups."


def _get_cloud_llm_config() -> Optional[Tuple[str, str, str]]:
    """Return (api_key, base_url, model_name) when LLM_API_KEY (or GROQ_API_KEY) is configured."""
    api_key = os.getenv("LLM_API_KEY", "").strip() or os.getenv("GROQ_API_KEY", "").strip()
    if not api_key:
        return None
    base_url = (os.getenv("LLM_BASE_URL", "").strip() or DEFAULT_LLM_BASE_URL).rstrip("/")
    model_name = os.getenv("MODEL_NAME", "").strip() or DEFAULT_CLOUD_MODEL
    return api_key, base_url, model_name


def _strip_json_fences(content: str) -> str:
    stripped = content.strip()
    match = re.match(r"^```(?:json)?\s*\n?(.*?)\n?```$", stripped, flags=re.DOTALL | re.IGNORECASE)
    return match.group(1).strip() if match else stripped


def _parse_and_validate_output(
    content_str: str,
    response_schema: Optional[Dict[str, Any]],
) -> Union[Dict[str, Any], str]:
    if not response_schema:
        return content_str
    parsed = json.loads(_strip_json_fences(content_str))
    jsonschema.validate(instance=parsed, schema=response_schema)
    return parsed


def _provider_error_code(resp: httpx.Response) -> str:
    try:
        err = resp.json().get("error", {})
        if isinstance(err, dict):
            return str(err.get("code") or err.get("type") or "unknown")
    except (ValueError, AttributeError):
        pass
    return "unknown"


def _retry_after_seconds(resp: httpx.Response) -> float:
    try:
        return max(0.5, float(resp.headers.get("retry-after", 2)))
    except ValueError:
        return 2.0


def _format_provider_error(status_code: int, err_code: str, model_name: str, base_url: str) -> str:
    if status_code in (401, 403):
        return f"Cloud LLM authentication failed (HTTP {status_code}, {err_code}); check LLM_API_KEY"
    if status_code == 404:
        return f"Cloud LLM model '{model_name}' not found at {base_url} (HTTP 404, {err_code}); check MODEL_NAME"
    if status_code == 429:
        return f"Cloud LLM rate limit exceeded (HTTP 429, {err_code}); retry-after wait exceeded"
    if status_code == 400:
        return f"Cloud LLM rejected request (HTTP 400, {err_code}) for model '{model_name}'; check MODEL_NAME or schema support"
    return f"Cloud LLM returned HTTP {status_code} ({err_code}) for model '{model_name}'"


async def _post_chat_completions(
    client: httpx.AsyncClient,
    base_url: str,
    api_key: str,
    model_name: str,
    payload: Dict[str, Any],
) -> httpx.Response:
    waited = 0.0
    while True:
        resp = await client.post(
            f"{base_url}/chat/completions",
            headers={"Authorization": f"Bearer {api_key}"},
            json=payload,
        )
        if resp.status_code != 429:
            return resp
        pause = _retry_after_seconds(resp)
        if waited + pause > MAX_RATE_LIMIT_WAIT_SECONDS:
            _log_llm(f"Cloud LLM 429 rate limit for model={model_name}; retry-after={pause}s exceeds cap")
            return resp
        _log_llm(f"Cloud LLM 429 rate limit for model={model_name}; sleeping {pause}s")
        await asyncio.sleep(pause)
        waited += pause


async def _call_openai_compatible_llm(
    workflow_id: str,
    api_key: str,
    base_url: str,
    model_name: str,
    prompt_version: str,
    system_prompt: str,
    user_prompt: str,
    response_schema: Optional[Dict[str, Any]],
    temperature: float,
    start_time: float,
) -> Dict[str, Any]:
    """Call an OpenAI-compatible /chat/completions endpoint (e.g. Groq) with 1 schema retry."""
    use_json_object_fallback = False
    max_attempts = 2

    for attempt in range(max_attempts):
        sys_msg = system_prompt
        payload: Dict[str, Any] = {
            "model": model_name,
            "messages": [
                {"role": "system", "content": sys_msg},
                {"role": "user", "content": user_prompt},
            ],
            "temperature": temperature,
        }
        if response_schema:
            if use_json_object_fallback:
                payload["messages"][0]["content"] = (
                    f"{sys_msg}\nReturn ONLY valid JSON matching this schema:\n{json.dumps(response_schema)}"
                )
                payload["response_format"] = {"type": "json_object"}
            else:
                payload["response_format"] = {
                    "type": "json_schema",
                    "json_schema": {"name": "answer", "schema": response_schema},
                }

        try:
            async with httpx.AsyncClient(timeout=45.0) as client:
                resp = await _post_chat_completions(client, base_url, api_key, model_name, payload)
        except httpx.TimeoutException as exc:
            _log_llm(f"workflow={workflow_id} cloud timeout model={model_name} base_url={base_url}")
            raise AppError(504, "TIMEOUT", f"Cloud LLM request to {base_url} timed out") from exc
        except httpx.RequestError as exc:
            _log_llm(f"workflow={workflow_id} cloud request error ({type(exc).__name__}) base_url={base_url}")
            raise AppError(
                503,
                "AI_UNAVAILABLE",
                f"Cloud LLM endpoint {base_url} is unreachable ({type(exc).__name__})",
            ) from exc

        if resp.status_code == 400 and response_schema and attempt < max_attempts - 1:
            err_code = _provider_error_code(resp)
            _log_llm(
                f"workflow={workflow_id} cloud HTTP 400 ({err_code}) on attempt {attempt + 1} "
                f"model={model_name}; retrying with json_object fallback"
            )
            if err_code == "json_validate_failed":
                continue
            if not use_json_object_fallback:
                use_json_object_fallback = True
                continue

        if resp.status_code != 200:
            err_code = _provider_error_code(resp)
            msg = _format_provider_error(resp.status_code, err_code, model_name, base_url)
            _log_llm(f"workflow={workflow_id} {msg}")
            raise AppError(503, "AI_UNAVAILABLE", msg)

        try:
            content_str = resp.json()["choices"][0]["message"]["content"] or ""
            output = _parse_and_validate_output(content_str, response_schema)
            latency_ms = max(1, int((time.perf_counter() - start_time) * 1000))
            return {
                "output": output,
                "model": model_name,
                "prompt_version": prompt_version,
                "latency_ms": latency_ms,
            }
        except (ValueError, KeyError, IndexError, TypeError, jsonschema.ValidationError) as exc:
            _log_llm(
                f"workflow={workflow_id} cloud schema/JSON error ({type(exc).__name__}) "
                f"attempt={attempt + 1} model={model_name}"
            )
            if attempt == max_attempts - 1:
                raise AppError(
                    502,
                    "AI_INVALID_OUTPUT",
                    f"AI output from '{model_name}' did not match the required JSON schema after retry",
                ) from exc

    raise AppError(502, "AI_INVALID_OUTPUT", f"AI output from '{model_name}' did not match the required JSON schema after retry")


async def generate_llm_completion(
    workflow_id: str,
    prompt_version: str,
    system_prompt: str,
    user_prompt: str,
    response_schema: Optional[Dict[str, Any]] = None,
    temperature: float = 0.2,
) -> Dict[str, Any]:
    """
    Contract S2: Calls OpenAI-compatible cloud LLM (when LLM_API_KEY is set),
    Ollama, or deterministic local engine in test mode, validates JSON schema
    with 1 automatic retry on bad shape, and returns
    {output, model, prompt_version, latency_ms}.
    """
    if not workflow_id or not prompt_version or not system_prompt or not user_prompt:
        raise AppError(400, "INVALID_INPUT", "workflow_id, prompt_version, system_prompt, and user_prompt are required")

    if len(user_prompt) > 20000:
        raise AppError(400, "INPUT_TOO_LONG", "user_prompt exceeds maximum length of 20000 characters")

    from core.flags import get_runtime_flags
    from core.settings import load_settings

    is_prod = load_settings().env == "production"
    forced_mode = os.getenv("MEDASSIST_AI_FORCE_ERROR") if not is_prod else None
    if forced_mode == "503":
        raise AppError(503, "AI_UNAVAILABLE", "AI service is down or unreachable")
    if forced_mode == "504":
        raise AppError(504, "TIMEOUT", "AI request timed out")
    if forced_mode == "502":
        raise AppError(502, "AI_INVALID_OUTPUT", "AI answer did not match the required format after retry")

    ai_mode = os.getenv("MEDASSIST_AI_MODE", "auto").strip().lower()
    flag_provider = str(get_runtime_flags().get("ai_provider") or "auto").strip().lower()
    if flag_provider in ("groq", "local", "ollama") and not (is_prod and flag_provider == "local"):
        if ai_mode != "local" or not is_prod:
            ai_mode = flag_provider
    model_name = get_llm_model_name()
    start_time = time.perf_counter()

    # Use configured OpenAI-compatible cloud LLM (e.g. Groq) unless forced to local/ollama
    if ai_mode not in ("local", "ollama"):
        cloud_cfg = _get_cloud_llm_config()
        if cloud_cfg is not None:
            api_key, base_url, cloud_model = cloud_cfg
            return await _call_openai_compatible_llm(
                workflow_id=workflow_id,
                api_key=api_key,
                base_url=base_url,
                model_name=cloud_model,
                prompt_version=prompt_version,
                system_prompt=system_prompt,
                user_prompt=user_prompt,
                response_schema=response_schema,
                temperature=temperature,
                start_time=start_time,
            )
        if ai_mode != "local":
            _log_llm(f"workflow={workflow_id} LLM_API_KEY not set (ai_mode={ai_mode}); trying Ollama")

    # Try calling live Ollama first if mode is 'ollama' or 'auto'
    ollama_failure: Optional[str] = None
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
                _log_llm(f"workflow={workflow_id} Ollama timeout url={get_ollama_base_url()}")
                ollama_failure = f"Ollama at {get_ollama_base_url()} timed out"
                if ai_mode == "ollama":
                    raise AppError(504, "TIMEOUT", ollama_failure) from exc
                break
            except httpx.RequestError as exc:
                _log_llm(f"workflow={workflow_id} Ollama unreachable ({type(exc).__name__}) url={get_ollama_base_url()}")
                ollama_failure = f"Ollama at {get_ollama_base_url()} is unreachable"
                if ai_mode == "ollama":
                    raise AppError(
                        503,
                        "AI_UNAVAILABLE",
                        f"Ollama at {get_ollama_base_url()} is unreachable (MEDASSIST_AI_MODE=ollama)",
                    ) from exc
                break

            if resp.status_code != 200:
                _log_llm(f"workflow={workflow_id} Ollama HTTP {resp.status_code} url={get_ollama_base_url()}")
                ollama_failure = f"Ollama returned HTTP {resp.status_code}"
                if ai_mode == "ollama":
                    raise AppError(503, "AI_UNAVAILABLE", ollama_failure)
                break

            content_str = resp.json().get("message", {}).get("content", "")
            try:
                output = _parse_and_validate_output(content_str, response_schema)
                latency_ms = max(1, int((time.perf_counter() - start_time) * 1000))
                return {
                    "output": output,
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

    if ai_mode != "local" or is_prod:
        detail = f" ({ollama_failure})" if ollama_failure else ""
        raise AppError(
            503,
            "AI_UNAVAILABLE",
            f"AI provider is not configured (set LLM_API_KEY){detail}",
        )

    # Deterministic grounded execution ONLY when MEDASSIST_AI_MODE=local (tests/offline dev)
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

    from core.settings import load_settings

    is_prod = load_settings().env == "production"
    if not is_prod and os.getenv("MEDASSIST_AI_FORCE_ERROR") == "503":
        raise AppError(503, "AI_UNAVAILABLE", "Embedding service is down")

    ai_mode = os.getenv("MEDASSIST_AI_MODE", "auto").strip().lower()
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
                        raise AppError(503, "AI_UNAVAILABLE", "Embedding endpoint failed")
                    vec = resp.json().get("embedding", [])
                    if not vec:
                        raise AppError(503, "AI_UNAVAILABLE", "Empty embedding returned")
                    dimensions = len(vec)
                    vectors.append(vec)
            return {
                "vectors": vectors,
                "model": model_name,
                "dimensions": dimensions,
            }
        except httpx.RequestError as exc:
            raise AppError(503, "AI_UNAVAILABLE", "Embedding service is unreachable") from exc

    if is_prod or ai_mode != "local":
        raise AppError(503, "AI_UNAVAILABLE", "Embedding service is not configured")

    # Deterministic normalized 768-d vectors ONLY for explicit offline local tests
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

