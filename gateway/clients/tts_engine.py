import hashlib
import logging
import math
import os
import re
import shutil
import struct
import subprocess
import time
import urllib.parse
import urllib.request
import uuid
import wave
from typing import List, Dict, Any, Optional, Tuple
from core.errors import AppError

log = logging.getLogger(__name__)

SAMPLE_RATE = 22050
AUDIO_STORE_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)), "audio_store")
AUDIO_CACHE_DIR = os.path.join(AUDIO_STORE_DIR, ".cache")
os.makedirs(AUDIO_STORE_DIR, exist_ok=True)
os.makedirs(AUDIO_CACHE_DIR, exist_ok=True)

MEDICINE_ARABIC_MAP: Dict[str, str] = {
    "Metformin HCl": "ميتفورمين هيدروكلوريد",
    "Metformin": "ميتفورمين",
    "Lisinopril": "ليسينوبريل",
    "Levothyroxine Sodium": "ليفوثيروكسين صوديوم",
    "Levothyroxine": "ليفوثيروكسين",
    "Salbutamol Inhaler": "بخاخ سالبيوتامول",
    "Salbutamol": "سالبيوتامول",
    "Budesonide/Formoterol": "بوديسونيد / فورموتيرول",
    "Budesonide": "بوديسونيد",
    "Formoterol": "فورموتيرول",
    "Atorvastatin": "أتورفاستاتين",
    "Amlodipine": "أملوديبين",
    "Amoxicillin": "أموكسيسيلين",
    "Omeprazole": "أوميبرازول",
    "Losartan": "لوسارتان",
    "Insulin Glargine": "إنسولين جلارجين",
    "Aspirin": "أسبرين",
    "Clopidogrel": "كلوبيدوجريل",
    "Paracetamol": "باراسيتامول",
    "Azithromycin": "أزيثرومايسين",
    "Demo-Drug": "ديمو-دواء",
}

_SORTED_MED_NAMES = sorted(MEDICINE_ARABIC_MAP.keys(), key=len, reverse=True)
_MEDICINE_LOOKUP_LOWER = {k.lower(): MEDICINE_ARABIC_MAP[k] for k in _SORTED_MED_NAMES}
_MEDICINE_PATTERN = re.compile(
    r"(?<![A-Za-z0-9\-/])("
    + "|".join(re.escape(name) for name in _SORTED_MED_NAMES)
    + r")(?![A-Za-z0-9\-/])(\s*\([^)]*[\u0600-\u06FF][^)]*\))?",
    re.IGNORECASE,
)
_ARABIC_GLOSS_PATTERN = re.compile(
    r"\s*\(\s*(?:"
    + "|".join(re.escape(v) for v in sorted(MEDICINE_ARABIC_MAP.values(), key=len, reverse=True))
    + r")\s*\)"
)
_ARABIC_CHAR_RE = re.compile(r"[\u0600-\u06FF]")
_SPEAKABLE_RE = re.compile(r"[\u0600-\u06FF0-9\u0660-\u0669]")
_LATIN_PHRASE_RE = re.compile(r"[A-Za-z][A-Za-z0-9\-/+.]*(?:\s+[A-Za-z][A-Za-z0-9\-/+.]*)*")


def format_bilingual_medicine_transcript(text: str) -> str:
    """Annotate recognized English medicine names with their Arabic name in parentheses."""
    if not text:
        return text

    def _replace(match: re.Match[str]) -> str:
        if match.group(2):
            return match.group(0)
        matched = match.group(1)
        arabic = _MEDICINE_LOOKUP_LOWER.get(matched.lower())
        return f"{matched} ({arabic})" if arabic else matched

    return _MEDICINE_PATTERN.sub(_replace, text)


def strip_arabic_medicine_gloss_for_speech(text: str, language: str = "ar") -> str:
    """
    Strip parenthetical Arabic medicine glosses so spoken audio keeps medicine names
    in English only, and convert Latin unit abbreviations for natural Arabic pronunciation.
    """
    if not text:
        return ""
    cleaned = _ARABIC_GLOSS_PATTERN.sub("", text)
    if language == "ar" or _ARABIC_CHAR_RE.search(cleaned):
        cleaned = re.sub(r"(\d+(?:\.\d+)?)\s*mg\b", r"\1 مليجرام", cleaned, flags=re.IGNORECASE)
        cleaned = re.sub(r"(\d+(?:\.\d+)?)\s*mcg\b", r"\1 ميكروجرام", cleaned, flags=re.IGNORECASE)
        cleaned = re.sub(r"(\d+(?:\.\d+)?)\s*ml\b", r"\1 مليلتر", cleaned, flags=re.IGNORECASE)
    return re.sub(r"\s{2,}", " ", cleaned).strip()


def split_bilingual_speech_segments(text: str, default_lang: str = "ar") -> List[Tuple[str, str]]:
    """Split text into ordered (lang, chunk) pairs: 'ar' for Arabic narration, 'en' for English medicine names."""
    prepared = strip_arabic_medicine_gloss_for_speech(text, default_lang)
    if not prepared:
        return []

    has_arabic = bool(_ARABIC_CHAR_RE.search(prepared))
    if not has_arabic and default_lang == "en":
        return [("en", prepared)]

    segments: List[Tuple[str, str]] = []
    cursor = 0
    for match in _LATIN_PHRASE_RE.finditer(prepared):
        before = prepared[cursor:match.start()].strip()
        if before and _SPEAKABLE_RE.search(before):
            segments.append(("ar" if has_arabic else default_lang, before))
        latin = match.group(0).strip()
        if latin:
            segments.append(("en", latin))
        cursor = match.end()

    tail = prepared[cursor:].strip()
    if tail and _SPEAKABLE_RE.search(tail):
        segments.append(("ar" if has_arabic else default_lang, tail))

    return segments or [("ar" if has_arabic else default_lang, prepared)]


def get_gateway_base_url() -> str:
    return os.getenv("GATEWAY_BASE_URL", "http://localhost:8000").rstrip("/")


def validate_tts_params(text: str, language: str, speed: float | None) -> float:
    if not text or not text.strip():
        raise AppError(400, "INVALID_INPUT", "text is required and cannot be empty")
    if len(text) > 5000:
        raise AppError(400, "TEXT_TOO_LONG", "text exceeds maximum length of 5000 characters")
    if language not in ("ar", "en"):
        raise AppError(400, "INVALID_INPUT", "language must be 'ar' or 'en'")
    actual_speed = 1.0 if speed is None else float(speed)
    if actual_speed < 0.75 or actual_speed > 2.0:
        raise AppError(400, "INVALID_INPUT", "speed must be between 0.75 and 2.0")
    return actual_speed


def _generate_pcm_frames(text: str, speed: float) -> Tuple[bytes, int]:
    """
    Generates 16-bit mono PCM audio frames at 22,050 Hz with a gentle speech-cadence
    harmonic envelope whose exact frame count reflects the text length and playback speed.
    Used when the local Piper binary is not installed on the host machine.
    """
    words = max(1, len(text.strip().split()))
    # Average speaking rate ~2.6 words/sec at 1.0x speed, min 1.2s per utterance
    duration_sec = max(1.2, (words / 2.6) / speed)
    num_samples = int(duration_sec * SAMPLE_RATE)

    buf = bytearray(num_samples * 2)
    base_freq = 220.0
    for i in range(num_samples):
        t = i / SAMPLE_RATE
        # Soft syllable-like amplitude modulation (3.5 Hz cadence) with fade-in/out
        fade = min(1.0, i / (0.05 * SAMPLE_RATE), (num_samples - i) / (0.05 * SAMPLE_RATE))
        syllable_env = 0.55 + 0.45 * math.sin(2.0 * math.pi * 3.5 * t)
        wave_val = (
            0.6 * math.sin(2.0 * math.pi * base_freq * t)
            + 0.3 * math.sin(2.0 * math.pi * (base_freq * 1.5) * t)
            + 0.1 * math.sin(2.0 * math.pi * (base_freq * 2.0) * t)
        )
        sample = int(3800 * fade * syllable_env * wave_val)
        struct.pack_into("<h", buf, i * 2, max(-32767, min(32767, sample)))

    return bytes(buf), num_samples


def _mp3_to_pcm(audio_bytes: bytes, speed: float, input_format: str = "mp3") -> bytes:
    """Decode compressed audio into 22,050 Hz mono s16 PCM, optionally applying tempo."""
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        raise RuntimeError("ffmpeg is not installed")
    cmd = [ffmpeg_bin, "-hide_banner", "-loglevel", "error", "-f", input_format, "-i", "pipe:0"]
    if abs(speed - 1.0) > 0.01:
        cmd.extend(["-filter:a", f"atempo={max(0.75, min(2.0, speed)):.2f}"])
    cmd.extend(["-ar", str(SAMPLE_RATE), "-ac", "1", "-f", "s16le", "pipe:1"])
    proc = subprocess.run(cmd, input=audio_bytes, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True, timeout=30)
    if not proc.stdout:
        raise RuntimeError("ffmpeg produced empty PCM stream")
    return proc.stdout


def _cache_lookup(key_material: str) -> Tuple[str, bytes | None]:
    cache_key = hashlib.sha256(key_material.encode("utf-8")).hexdigest()[:32]
    cache_path = os.path.join(AUDIO_CACHE_DIR, f"{cache_key}.pcm")
    if os.path.isfile(cache_path) and os.path.getsize(cache_path) > 0:
        with open(cache_path, "rb") as fh:
            return cache_path, fh.read()
    return cache_path, None


def _cache_store(cache_path: str, pcm: bytes) -> None:
    try:
        with open(cache_path, "wb") as fh:
            fh.write(pcm)
    except OSError:
        pass


def _natural_pause_text(text: str) -> str:
    """Make sure sentence boundaries carry punctuation so neural voices breathe naturally."""
    cleaned = re.sub(r"\s*\n+\s*", ". ", text.strip())
    cleaned = re.sub(r"\.\s*\.", ".", cleaned)
    return cleaned


OPENAI_TTS_INSTRUCTIONS = (
    "Speak like a warm, calm, caring human medical assistant. Use natural Egyptian Arabic intonation, "
    "short natural pauses between sentences, and a clear unhurried pace. Pronounce medicine names "
    "(written in English letters) clearly in English."
)


def _pcm_resample(raw_pcm: bytes, source_rate: int, speed: float, channels: int = 1) -> bytes:
    """Convert raw s16le PCM at source_rate/channels to 22,050 Hz mono, applying optional tempo."""
    if channels == 1 and source_rate == SAMPLE_RATE and abs(speed - 1.0) <= 0.01:
        return raw_pcm
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        raise RuntimeError("ffmpeg is not installed")
    cmd = [
        ffmpeg_bin, "-hide_banner", "-loglevel", "error",
        "-f", "s16le", "-ar", str(source_rate), "-ac", str(max(1, channels)), "-i", "pipe:0",
    ]
    if abs(speed - 1.0) > 0.01:
        cmd.extend(["-filter:a", f"atempo={max(0.75, min(2.0, speed)):.2f}"])
    cmd.extend(["-ar", str(SAMPLE_RATE), "-ac", "1", "-f", "s16le", "pipe:1"])
    proc = subprocess.run(cmd, input=raw_pcm, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True, timeout=30)
    return proc.stdout


def _extract_gemini_pcm(raw_audio: bytes, mime_type: str) -> Tuple[bytes, int, int]:
    """Extract (pcm_s16le_bytes, sample_rate, channels) from Gemini inlineData payload."""
    lower_mime = (mime_type or "").lower()
    if "wav" in lower_mime or raw_audio[:4] == b"RIFF":
        import io

        with wave.open(io.BytesIO(raw_audio), "rb") as wf:
            return wf.readframes(wf.getnframes()), wf.getframerate(), wf.getnchannels()
    rate_match = re.search(r"rate=(\d+)", mime_type or "")
    source_rate = int(rate_match.group(1)) if rate_match else 24000
    ch_match = re.search(r"channels=(\d+)", mime_type or "")
    channels = int(ch_match.group(1)) if ch_match else 1
    return raw_audio, source_rate, channels


GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta"
_GEMINI_TTS_CANDIDATES_CACHE: Dict[str, List[str]] = {}
_GEMINI_STYLE_UNSUPPORTED_MODELS: set[str] = set()

GEMINI_TTS_DIRECTOR_NOTES = {
    "ar": (
        "Warm, calm, reassuring medical assistant with natural Egyptian Arabic intonation, "
        "natural breathing, brief pauses at commas, clear stops between sentences, and clear "
        "English pronunciation for English medicine names"
    ),
    "en": (
        "Warm, calm, reassuring medical assistant, unhurried and clear, with natural breathing, "
        "brief pauses at commas and clear stops between sentences"
    ),
}


def _gemini_api_key() -> str:
    return (os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY") or "").strip()


def rank_gemini_tts_models(model_names: List[str]) -> List[str]:
    """Rank Gemini TTS models: newest generation first, preferring Flash (fast + higher quota) over Pro/Lite."""
    def _rank(name: str) -> Tuple[float, int, int]:
        version_match = re.search(r"gemini-(\d+(?:\.\d+)?)", name)
        version = float(version_match.group(1)) if version_match else 0.0
        if "flash" in name and "lite" not in name:
            tier = 2
        elif "pro" in name:
            tier = 1
        else:
            tier = 0
        stable = 0 if "preview" in name or "exp" in name else 1
        return (version, tier, stable)

    return sorted(set(model_names), key=_rank, reverse=True)


def _resolve_gemini_tts_candidates(api_key: str) -> List[str]:
    """Return ordered Gemini TTS model IDs to try, using GEMINI_TTS_MODEL first if configured."""
    explicit = os.getenv("GEMINI_TTS_MODEL", "").strip()
    if explicit:
        return [explicit]
    if "models" in _GEMINI_TTS_CANDIDATES_CACHE:
        return _GEMINI_TTS_CANDIDATES_CACHE["models"]
    import httpx

    discovered: List[str] = []
    try:
        resp = httpx.get(
            f"{GEMINI_API_BASE}/models",
            params={"pageSize": 1000},
            headers={"x-goog-api-key": api_key},
            timeout=15.0,
        )
        resp.raise_for_status()
        discovered = [
            m["name"].split("/", 1)[-1]
            for m in resp.json().get("models", [])
            if "tts" in m.get("name", "").lower()
            and "generateContent" in m.get("supportedGenerationMethods", [])
        ]
    except Exception:
        discovered = []

    ranked = rank_gemini_tts_models(discovered)
    for default_model in ("gemini-2.5-flash-preview-tts", "gemini-2.5-pro-preview-tts"):
        if default_model not in ranked:
            ranked.append(default_model)
    _GEMINI_TTS_CANDIDATES_CACHE["models"] = ranked
    return ranked


def _build_gemini_tts_payload(
    model: str,
    text: str,
    voice: str,
    director: str,
    *,
    include_style: bool = True,
) -> Dict[str, Any]:
    """Build a Gemini TTS request keeping `parts[].text` strictly verbatim (never embedding style notes)."""
    part: Dict[str, Any] = {"text": text}
    payload: Dict[str, Any] = {
        "contents": [{"role": "user", "parts": [part]}],
        "generationConfig": {
            "responseModalities": ["AUDIO"],
            "speechConfig": {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": voice}}},
        },
    }
    if include_style and director:
        version_match = re.search(r"gemini-(\d+(?:\.\d+)?)", model)
        version = float(version_match.group(1)) if version_match else 0.0
        if version >= 3.0:
            part["speechMetadata"] = {"style": director}
        else:
            payload["systemInstruction"] = {"parts": [{"text": director}]}
    return payload


def _synthesize_gemini_tts(
    text: str,
    language: str,
    speed: float,
    errors: Optional[List[str]] = None,
    voice_override: str | None = None,
) -> bytes | None:
    """Gemini native-audio TTS: human-like conversational voice with style control."""
    api_key = _gemini_api_key()
    if not api_key:
        if errors is not None:
            errors.append("Gemini TTS skipped: GEMINI_API_KEY is not set")
        return None
    candidates = _resolve_gemini_tts_candidates(api_key)
    if not candidates:
        if errors is not None:
            errors.append("Gemini TTS skipped: no compatible TTS model available")
        return None
    voice = (voice_override or "").strip() or os.getenv(
        "GEMINI_TTS_VOICE", "Sulafat" if language == "ar" else "Achird"
    )
    director = (
        os.getenv("GEMINI_TTS_STYLE")
        or GEMINI_TTS_DIRECTOR_NOTES.get(language, GEMINI_TTS_DIRECTOR_NOTES["en"])
    ).strip()

    import base64
    import httpx

    for model in candidates[:5]:
        cache_path, cached = _cache_lookup(f"gemini:v2:{model}:{voice}:{speed:.2f}:{director}:{text}")
        if cached:
            return cached

        include_style = model not in _GEMINI_STYLE_UNSUPPORTED_MODELS
        transient_retried = False
        while True:
            try:
                payload = _build_gemini_tts_payload(
                    model,
                    text,
                    voice,
                    director,
                    include_style=include_style,
                )
                resp = httpx.post(
                    f"{GEMINI_API_BASE}/models/{model}:generateContent",
                    headers={"x-goog-api-key": api_key, "Content-Type": "application/json"},
                    json=payload,
                    timeout=90.0,
                )
                if resp.status_code in (400, 500) and include_style:
                    _GEMINI_STYLE_UNSUPPORTED_MODELS.add(model)
                    include_style = False
                    continue
                if resp.status_code == 429:
                    lower_err = (resp.text or "").lower()
                    is_quota = any(
                        tok in lower_err
                        for tok in ("quota", "billing", "limit exceeded", "resource_exhausted")
                    )
                    if is_quota or transient_retried:
                        if errors is not None:
                            errors.append(f"Gemini TTS ({model}): rate limit or quota exceeded (HTTP 429)")
                        break
                    transient_retried = True
                    time.sleep(1.5)
                    continue
                if resp.status_code in (500, 503) and not transient_retried:
                    transient_retried = True
                    time.sleep(1.5)
                    continue
                resp.raise_for_status()
                parts = resp.json()["candidates"][0]["content"]["parts"]
                inline = next(
                    p.get("inlineData") or p.get("inline_data")
                    for p in parts
                    if p.get("inlineData") or p.get("inline_data")
                )
                raw_audio = base64.b64decode(inline["data"])
                mime_type = inline.get("mimeType", "") or inline.get("mime_type", "")
                raw_pcm, source_rate, channels = _extract_gemini_pcm(raw_audio, mime_type)
                pcm = _pcm_resample(raw_pcm, source_rate, speed, channels=channels)
                if pcm:
                    _cache_store(cache_path, pcm)
                    return pcm
                break
            except Exception as exc:  # noqa: BLE001
                log.warning("Gemini TTS failed (%s/%s): %s", model, voice, exc)
                if errors is not None:
                    errors.append(f"Gemini TTS ({model}): {exc}")
                break
    return None


def _synthesize_openai_tts(
    text: str,
    language: str,
    speed: float,
    errors: Optional[List[str]] = None,
    voice_override: str | None = None,
) -> bytes | None:
    """ChatGPT-quality neural voice. Used only when OPENAI_API_KEY is configured."""
    api_key = os.getenv("OPENAI_API_KEY", "").strip()
    if not api_key:
        if errors is not None:
            errors.append("OpenAI TTS skipped: OPENAI_API_KEY is not set")
        return None
    model = os.getenv("OPENAI_TTS_MODEL", "gpt-4o-mini-tts")
    voice = (voice_override or "").strip() or os.getenv("OPENAI_TTS_VOICE", "nova")
    cache_path, cached = _cache_lookup(f"openai:{model}:{voice}:{speed:.2f}:{text}")
    if cached:
        return cached
    import httpx

    payload: Dict[str, Any] = {
        "model": model,
        "voice": voice,
        "input": text,
        "response_format": "mp3",
        "speed": max(0.75, min(2.0, speed)),
    }
    if model.startswith("gpt-4o"):
        payload["instructions"] = OPENAI_TTS_INSTRUCTIONS
    try:
        resp = httpx.post(
            "https://api.openai.com/v1/audio/speech",
            headers={"Authorization": f"Bearer {api_key}"},
            json=payload,
            timeout=60.0,
        )
        resp.raise_for_status()
        pcm = _mp3_to_pcm(resp.content, 1.0)
    except Exception as exc:
        log.warning("OpenAI TTS failed: %s", exc)
        if errors is not None:
            errors.append(f"OpenAI TTS: {exc}")
        return None
    _cache_store(cache_path, pcm)
    return pcm


def _edge_voice_for(language: str) -> str:
    if language == "ar":
        return os.getenv("MEDASSIST_TTS_VOICE_AR", "ar-EG-SalmaNeural")
    return os.getenv("MEDASSIST_TTS_VOICE_EN", "en-US-AvaMultilingualNeural")


def _split_natural_sentences(text: str) -> List[str]:
    """Split text at sentence stops so voices pause cleanly like a human speaker."""
    parts = [p.strip() for p in re.split(r"(?<=[.!?؟])\s+", text.strip()) if p.strip()]
    return parts or ([text.strip()] if text.strip() else [])


def _synthesize_edge_neural_tts(
    text: str,
    language: str,
    speed: float,
    errors: Optional[List[str]] = None,
    voice_override: str | None = None,
) -> bytes | None:
    """Natural human-like Microsoft neural voices (free, no API key) via edge-tts."""
    try:
        import edge_tts  # noqa: F401
    except ImportError:
        if errors is not None:
            errors.append("Edge TTS unavailable: edge-tts package not installed")
        return None
    import asyncio
    import concurrent.futures

    voice = (voice_override or "").strip() or _edge_voice_for(language)
    # Slightly relaxed default pace (-5%) sounds much closer to calm human conversation
    rate_pct = int(round((max(0.75, min(2.0, speed)) - 1.0) * 100))
    if abs(speed - 1.0) <= 0.01:
        rate_pct = -5
    rate = f"{rate_pct:+d}%"
    cache_path, cached = _cache_lookup(f"edge-v2:{voice}:{rate}:{text}")
    if cached:
        return cached

    sentences = _split_natural_sentences(text)

    async def _run() -> List[bytes]:
        import edge_tts

        audio_parts: List[bytes] = []
        for sentence in sentences:
            communicate = edge_tts.Communicate(sentence, voice, rate=rate, pitch="+0Hz")
            chunks = bytearray()
            async for message in communicate.stream():
                if message.get("type") == "audio":
                    chunks.extend(message["data"])
            if chunks:
                audio_parts.append(bytes(chunks))
        return audio_parts

    try:
        # Run in a dedicated thread so this works from both sync and async FastAPI routes.
        with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
            mp3_parts = pool.submit(lambda: asyncio.run(_run())).result(timeout=60)
        if not mp3_parts:
            return None
        breath_pause = b"\x00\x00" * int(0.32 * SAMPLE_RATE)
        combined = bytearray()
        for idx, mp3_bytes in enumerate(mp3_parts):
            combined.extend(_mp3_to_pcm(mp3_bytes, 1.0))
            if idx < len(mp3_parts) - 1:
                combined.extend(breath_pause)
        pcm = bytes(combined)
    except Exception as exc:
        log.warning("OpenAI TTS failed: %s", exc)
        if errors is not None:
            errors.append(f"OpenAI TTS: {exc}")
        return None
    _cache_store(cache_path, pcm)
    return pcm


def _chunk_speech_text(text: str, max_chars: int = 180) -> List[str]:
    if len(text) <= max_chars:
        return [text]
    chunks: List[str] = []
    remaining = text.strip()
    while remaining:
        if len(remaining) <= max_chars:
            chunks.append(remaining)
            break
        split_at = max(
            remaining.rfind("،", 0, max_chars),
            remaining.rfind(".", 0, max_chars),
            remaining.rfind(" ", 0, max_chars),
        )
        if split_at <= 0:
            split_at = max_chars
        chunks.append(remaining[:split_at].strip())
        remaining = remaining[split_at:].lstrip(" ،.")
    return [c for c in chunks if c]


def _synthesize_google_tts_chunk(chunk_text: str, lang: str, speed: float, ffmpeg_bin: str) -> bytes:
    cache_key = hashlib.sha256(f"{lang}:{speed:.2f}:{chunk_text}".encode("utf-8")).hexdigest()[:24]
    cache_path = os.path.join(AUDIO_CACHE_DIR, f"{cache_key}.pcm")
    if os.path.isfile(cache_path) and os.path.getsize(cache_path) > 0:
        with open(cache_path, "rb") as fh:
            return fh.read()

    encoded_q = urllib.parse.quote(chunk_text)
    url = f"https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl={lang}&q={encoded_q}"
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"},
    )
    with urllib.request.urlopen(req, timeout=8) as resp:
        mp3_bytes = resp.read()
    if not mp3_bytes:
        raise RuntimeError("Empty TTS response")

    cmd = [ffmpeg_bin, "-hide_banner", "-loglevel", "error", "-f", "mp3", "-i", "pipe:0"]
    if abs(speed - 1.0) > 0.01:
        safe_speed = max(0.75, min(2.0, speed))
        cmd.extend(["-filter:a", f"atempo={safe_speed:.2f}"])
    cmd.extend(["-ar", str(SAMPLE_RATE), "-ac", "1", "-f", "s16le", "pipe:1"])

    proc = subprocess.run(
        cmd,
        input=mp3_bytes,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=True,
        timeout=15,
    )
    pcm_bytes = proc.stdout
    if not pcm_bytes:
        raise RuntimeError("ffmpeg produced empty PCM stream")

    try:
        with open(cache_path, "wb") as fh:
            fh.write(pcm_bytes)
    except OSError:
        pass

    return pcm_bytes


def _synthesize_bilingual_google_tts(
    text: str,
    language: str,
    speed: float,
    errors: List[str] | None = None,
) -> Tuple[bytes, int] | None:
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        return None

    segments = split_bilingual_speech_segments(text, language)
    if not segments:
        return None

    combined = bytearray()
    gap_bytes = b"\x00\x00" * int(0.07 * SAMPLE_RATE)

    try:
        for seg_idx, (seg_lang, seg_text) in enumerate(segments):
            chunks = _chunk_speech_text(seg_text)
            for chunk in chunks:
                pcm_bytes = _synthesize_google_tts_chunk(chunk, seg_lang, speed, ffmpeg_bin)
                combined.extend(pcm_bytes)
            if seg_idx < len(segments) - 1:
                combined.extend(gap_bytes)
    except Exception as exc:
        log.warning("Google translate TTS failed: %s", exc)
        if errors is not None:
            errors.append(f"Google TTS: {exc}")
        return None

    if len(combined) == 0:
        return None
    return bytes(combined), len(combined) // 2


def _synthesize_raw_frames(
    text: str,
    language: str,
    speed: float,
    voice: str | None = None,
) -> Tuple[bytes, int]:
    from core.settings import load_settings

    is_prod = load_settings().env == "production"
    if not is_prod and os.getenv("MEDASSIST_TTS_FORCE_DOWN") == "true":
        raise AppError(503, "TTS_UNAVAILABLE", "Speech synthesis service is unavailable")

    speech_text = strip_arabic_medicine_gloss_for_speech(text, language) or text

    piper_bin = shutil.which("piper")
    model_path = os.getenv(
        "PIPER_MODEL_AR" if language == "ar" else "PIPER_MODEL_EN", ""
    )
    if piper_bin and model_path and os.path.isfile(model_path):
        tmp_path = os.path.join(AUDIO_STORE_DIR, f"tmp_{uuid.uuid4().hex}.wav")
        try:
            length_scale = round(1.0 / speed, 3)
            subprocess.run(
                [
                    piper_bin,
                    "--model",
                    model_path,
                    "--length_scale",
                    str(length_scale),
                    "--output_file",
                    tmp_path,
                ],
                input=speech_text.encode("utf-8"),
                check=True,
                timeout=30,
            )
            with wave.open(tmp_path, "rb") as wf:
                frames = wf.readframes(wf.getnframes())
                return frames, wf.getnframes()
        except Exception as exc:
            raise AppError(503, "TTS_UNAVAILABLE", f"Piper synthesis failed: {exc}") from exc
        finally:
            if os.path.exists(tmp_path):
                os.remove(tmp_path)

    tts_mode = os.getenv("MEDASSIST_TTS_MODE", "auto").strip().lower()
    if tts_mode == "local":
        if is_prod:
            raise AppError(503, "TTS_UNAVAILABLE", "Synthetic local TTS mode is disabled in production")
        return _generate_pcm_frames(speech_text, speed)

    natural_text = _natural_pause_text(speech_text)
    errors: List[str] = []

    # 0) Gemini native-audio TTS (most human-like) when GEMINI_API_KEY is configured
    if tts_mode in ("auto", "gemini"):
        pcm = _synthesize_gemini_tts(natural_text, language, speed, errors=errors, voice_override=voice)
        if pcm:
            return pcm, len(pcm) // 2

    # 1) ChatGPT voice (OpenAI gpt-4o-mini-tts) when an API key is configured
    if tts_mode in ("auto", "openai"):
        pcm = _synthesize_openai_tts(natural_text, language, speed, errors=errors, voice_override=voice)
        if pcm:
            return pcm, len(pcm) // 2

    # 2) Free human-like Microsoft neural voice (non-prod fallback unless explicitly enabled)
    if tts_mode in ("auto", "neural", "edge"):
        pcm = _synthesize_edge_neural_tts(natural_text, language, speed, errors=errors, voice_override=voice)
        if pcm:
            return pcm, len(pcm) // 2

    # 3) Legacy unofficial Google TTS scraping (explicit non-production dev only)
    if not is_prod and tts_mode in ("google",):
        bilingual_result = _synthesize_bilingual_google_tts(speech_text, language, speed, errors=errors)
        if bilingual_result is not None:
            return bilingual_result
        errors.append("Google TTS failed or ffmpeg is not installed")

    detail = "; ".join(errors) if errors else f"No voice provider available for MEDASSIST_TTS_MODE={tts_mode}"
    raise AppError(503, "TTS_UNAVAILABLE", f"Speech synthesis failed: {detail}")


def _wav_bytes_from_pcm(pcm_bytes: bytes) -> bytes:
    import io

    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)
        wf.writeframes(pcm_bytes)
    return buf.getvalue()


def _write_wav_file(filename: str, pcm_bytes: bytes, *, persist_remote: bool = True) -> str:
    wav_bytes = _wav_bytes_from_pcm(pcm_bytes)
    filepath = os.path.join(AUDIO_STORE_DIR, filename)
    with open(filepath, "wb") as fh:
        fh.write(wav_bytes)
    # Persist to Supabase private PHI bucket when configured (survives ephemeral container restarts)
    if persist_remote:
        try:
            from clients.storage_client import is_supabase_storage_enabled, upload_object

            if is_supabase_storage_enabled():
                coro = upload_object(f"audio/tts/{filename}", wav_bytes, "audio/wav")
                try:
                    asyncio.get_running_loop()
                    with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
                        pool.submit(lambda: asyncio.run(coro)).result(timeout=30)
                except RuntimeError:
                    asyncio.run(coro)
        except Exception as exc:
            log.warning("Failed to persist TTS WAV to remote storage (%s): %s", filename, type(exc).__name__)
    return filepath


def synthesize_speech(
    text: str,
    language: str = "en",
    voice: str | None = None,
    speed: float | None = 1.0,
    *,
    persist_remote: bool = True,
) -> Dict[str, Any]:
    """Contract S1: Synthesize text into an authenticated audio file and return metadata."""
    actual_speed = validate_tts_params(text, language, speed)
    pcm_bytes, num_samples = _synthesize_raw_frames(text, language, actual_speed, voice=voice)

    filename = f"tts_{uuid.uuid4().hex[:12]}.wav"
    _write_wav_file(filename, pcm_bytes, persist_remote=persist_remote)
    duration_seconds = round(num_samples / SAMPLE_RATE, 2)

    return {
        "audio_url": f"{get_gateway_base_url()}/api/audio/{filename}",
        "duration_seconds": duration_seconds,
        "characters": len(text),
    }


def synthesize_sections(
    sections: List[Dict[str, str]],
    language: str = "ar",
    speed: float | None = 1.0,
    file_prefix: str = "readaloud",
) -> Dict[str, Any]:
    """
    Synthesizes each section separately, measures its exact frame count to compute
    accurate start_second offsets, concatenates all sections into a single WAV file,
    and returns the full transcript and timed sections.
    """
    if not sections:
        raise AppError(400, "INVALID_INPUT", "At least one section is required for read-aloud")

    actual_speed = validate_tts_params(
        " ".join(f"{s.get('heading', '')}. {s.get('text', '')}" for s in sections),
        language,
        speed,
    )

    combined_pcm = bytearray()
    cumulative_samples = 0
    pause_samples = int(0.6 * SAMPLE_RATE)  # 600ms natural breath pause between sections
    pause_bytes = b"\x00\x00" * pause_samples

    timed_sections: List[Dict[str, Any]] = []
    transcript_parts: List[str] = []

    for idx, sec in enumerate(sections):
        heading = sec.get("heading", "").strip()
        body = sec.get("text", "").strip()
        spoken_text = f"{heading}. {body}" if heading else body

        start_second = round(cumulative_samples / SAMPLE_RATE, 2)
        pcm_bytes, num_samples = _synthesize_raw_frames(spoken_text, language, actual_speed)

        combined_pcm.extend(pcm_bytes)
        cumulative_samples += num_samples

        if idx < len(sections) - 1:
            combined_pcm.extend(pause_bytes)
            cumulative_samples += pause_samples

        timed_sections.append(
            {
                "heading": heading,
                "text": body,
                "start_second": start_second,
            }
        )
        transcript_parts.append(spoken_text)

    filename = f"{file_prefix}_{uuid.uuid4().hex[:10]}.wav"
    _write_wav_file(filename, bytes(combined_pcm))
    total_duration = round(cumulative_samples / SAMPLE_RATE, 2)

    return {
        "audio_url": f"{get_gateway_base_url()}/api/audio/{filename}",
        "duration_seconds": total_duration,
        "transcript": format_bilingual_medicine_transcript("\n\n".join(transcript_parts)),
        "sections": timed_sections,
    }


async def audio_file_exists(audio_url: str | None) -> bool:
    """Return True when the WAV referenced by `audio_url` is reachable on disk or Supabase."""
    if not audio_url:
        return False
    filename = os.path.basename(audio_url.split("?", 1)[0].strip())
    if not filename or not filename.endswith(".wav"):
        return False
    disk_path = os.path.abspath(os.path.join(AUDIO_STORE_DIR, filename))
    if disk_path.startswith(os.path.abspath(AUDIO_STORE_DIR)) and os.path.isfile(disk_path):
        return True
    try:
        from clients.storage_client import download_object, is_supabase_storage_enabled

        if is_supabase_storage_enabled():
            await download_object(f"audio/tts/{filename}")
            return True
    except Exception:
        return False
    return False

