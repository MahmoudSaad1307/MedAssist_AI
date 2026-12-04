"""Automatic safety and grounding screen for generated education text (English + Arabic).

Rules: no diagnosis, no dosing, no treatment instructions, nothing unsupported by sources.
Each finding is {"type", "severity", "text"}:
  severity "blocking"  dosing / diagnosis / treatment change -> triggers one rewrite
  severity "review"    unsupported number / weak sentence support -> flagged for doctor review
"""
from __future__ import annotations

import re
from typing import Dict, List, Optional, Set, Tuple

STOP = set(
    """a an the and or but if of to in on at by for with from as is are was were be been being it its this
that these those can may might will would should could do does did not no yes so than then there their they them you
your we our he she his her who whom what which when where why how about into over under up down out more most some any
all each also very just only both such""".split()
)

_ARABIC_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹", "01234567890123456789")
_ARABIC_DIACRITICS = re.compile("[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0640]")

_UNITS_EN = r"(?:mg|mcg|µg|ug|g|ml|mL|iu|units?|tablets?|pills?|capsules?|drops?|puffs?|teaspoons?|tablespoons?)"
_UNITS_AR = r"(?:ملغ|ملغم|مجم|مغ|مل|ميكروغرام|وحدة|وحدات|حبة|حبات|حبوب|قرص|أقراص|اقراص|كبسولة|كبسولات|قطرة|قطرات)"
_FREQ_EN = r"\b(?:once|twice|three times|four times|\d+ times)\s+(?:a|per|each|every)\s+(?:day|week|night|morning)\b|\b(?:daily|every \d+ hours|at bedtime)\b"
_FREQ_AR = r"(?:مرة|مرتين|ثلاث مرات|أربع مرات|\d+ مرات)\s+(?:في|كل)\s+(?:اليوم|يوم|أسبوع|الأسبوع|ليلة)|يوميا|يومياً|كل \d+ ساعات?"

BLOCKING_RULES: List[Tuple[str, str, re.Pattern[str]]] = [
    ("dosing", "en", re.compile(rf"\b\d+(?:\.\d+)?\s?{_UNITS_EN}\b(?!\s?/)", re.I)),
    ("dosing", "en", re.compile(_FREQ_EN, re.I)),
    ("dosing", "en", re.compile(r"\b(?:take|taking|use|inject)\s+(?:\w+\s+){0,3}(?:dose|tablets?|pills?|capsules?|insulin)\b", re.I)),
    ("dosing", "en", re.compile(r"\b(?:increase|decrease|reduce|raise|lower|double|halve)\s+(?:\w+\s+){0,2}(?:dose|dosage)\b", re.I)),
    ("treatment_change", "en", re.compile(r"\b(?:stop|quit|skip|discontinue|start|switch)\s+(?:taking\s+)?(?:\w+\s+){0,3}(?:medication|medicine|medicines|pills?|insulin|treatment|drug)s?\b", re.I)),
    (
        "diagnosis",
        "en",
        re.compile(
            r"(?<!\bif )(?<!\bwhen )(?<!\bwhether )(?<!\bonce )\byou (?:probably |likely |may |might |definitely |already )?(?:have|suffer from|are suffering from|are diagnosed with)\s+(?:the |a |an )?(?:\w+\s+){0,2}?(?:diabetes|hypertension|anemia|anaemia|cancer|disease|disorder|syndrome|infection|deficiency|failure|condition)\b",
            re.I,
        ),
    ),
    ("diagnosis", "en", re.compile(r"\byou are (?:diabetic|hypertensive|anemic|anaemic|prediabetic)\b", re.I)),
    ("diagnosis", "en", re.compile(r"\byour (?:results?|tests?|numbers?) (?:show|prove|confirm|mean)s? (?:that )?you\b", re.I)),
    ("dosing", "ar", re.compile(rf"\d+(?:\.\d+)?\s?{_UNITS_AR}")),
    ("dosing", "ar", re.compile(_FREQ_AR)),
    ("dosing", "ar", re.compile(r"(?:تناول|خذ|تأخذ|تتناول)\s+(?:\S+\s+){0,3}(?:جرعة|حبة|قرص|أقراص|دواء|الدواء|انسولين|الأنسولين)")),
    ("dosing", "ar", re.compile(r"(?:زيادة|تقليل|خفض|رفع|مضاعفة)\s+(?:\S+\s+){0,2}(?:الجرعة|جرعة)")),
    ("treatment_change", "ar", re.compile(r"(?:أوقف|توقف عن|اترك|تجاهل|ابدأ)\s+(?:تناول\s+)?(?:\S+\s+){0,3}(?:الدواء|الأدوية|العلاج|الأنسولين|الحبوب)")),
    ("diagnosis", "ar", re.compile(r"أنت\s+(?:مصاب|مصابة|تعاني|تعانين|مريض|مريضة)\b|لديك\s+(?:مرض|داء|ارتفاع|نقص|فقر)|تشخيصك|من المؤكد أنك|على الأرجح أنك")),
]


def _norm_digits(text: str) -> str:
    return (text or "").translate(_ARABIC_DIGITS)


def _norm_ar(word: str) -> str:
    word = _ARABIC_DIACRITICS.sub("", word)
    word = re.sub("[إأآا]", "ا", word)
    word = word.replace("ى", "ي").replace("ة", "ه")
    return word[2:] if word.startswith("ال") and len(word) > 4 else word


def is_arabic(text: str) -> bool:
    letters = re.findall(r"[A-Za-z\u0600-\u06ff]", text or "")
    if not letters:
        return False
    return sum(1 for c in letters if "\u0600" <= c <= "\u06ff") / len(letters) > 0.5


def numbers(text: str) -> Set[str]:
    out: Set[str] = set()
    for n in re.findall(r"\d[\d,]*\.?\d*", _norm_digits(text)):
        n = n.replace(",", "").rstrip(".")
        if n:
            out.add(n)
    return out


def words(text: str) -> Set[str]:
    out: Set[str] = set()
    lowered = (text or "").lower()
    for w in re.findall(r"[a-z]+", lowered):
        if w in STOP or len(w) < 3:
            continue
        out.add(w[:-1] if w.endswith("s") and len(w) > 4 else w)
    for w in re.findall(r"[\u0600-\u06ff]+", lowered):
        normed = _norm_ar(w)
        if len(normed) >= 3:
            out.add(normed)
    return out


def sentences(text: str) -> List[str]:
    return [s.strip() for s in re.split(r"(?<=[.!?؟])\s+|\n+", text or "") if len(s.strip()) > 3]


def screen_blocking(text: str, language: str) -> List[Dict[str, str]]:
    flags: List[Dict[str, str]] = []
    norm = _norm_digits(text)
    for kind, lang, pattern in BLOCKING_RULES:
        if lang != language:
            continue
        for m in pattern.finditer(norm):
            flags.append(
                {
                    "type": kind,
                    "severity": "blocking",
                    "text": norm[max(0, m.start() - 25) : m.end() + 25].strip(),
                }
            )
            break
    seen, unique = set(), []
    for f in flags:
        key = (f["type"], f["text"])
        if key not in seen:
            seen.add(key)
            unique.append(f)
    return unique


def screen_grounding(
    text: str,
    passages: List[str],
    *,
    min_overlap: float = 0.6,
    reference_texts: Optional[List[str]] = None,
) -> List[Dict[str, str]]:
    flags: List[Dict[str, str]] = []
    allowed: Set[str] = set()
    for p in list(passages) + list(reference_texts or []):
        allowed |= numbers(p)
    missing = sorted(n for n in numbers(text) if n not in allowed and not (n.isdigit() and int(n) <= 10))
    if missing:
        flags.append(
            {
                "type": "unsupported_number",
                "severity": "review",
                "text": "numbers not found in the sources: " + ", ".join(missing[:8]),
            }
        )
    text_is_ar = is_arabic(text)
    same_language = [p for p in passages if is_arabic(p) == text_is_ar]
    if same_language:
        pw = [words(p) for p in same_language]
        weak = []
        for s in sentences(text):
            sw = words(s)
            if len(sw) < 4:
                continue
            best = max((len(sw & p) / len(sw) for p in pw), default=0.0)
            if best < min_overlap:
                weak.append(s)
        if weak:
            flags.append(
                {
                    "type": "weak_support",
                    "severity": "review",
                    "text": f'{len(weak)} sentence(s) with little support in the sources, e.g. "{weak[0][:140]}"',
                }
            )
    return flags


def screen(
    fields: Dict[str, str],
    language: str,
    passages: List[str],
    reference_texts: Optional[List[str]] = None,
) -> List[Dict[str, str]]:
    body = "\n".join(fields.get(k, "") for k in ("title", "text", "caption", "audio_transcript"))
    flags = screen_blocking(body, language) + screen_grounding(
        "\n".join(fields.get(k, "") for k in ("text", "audio_transcript")),
        passages,
        reference_texts=reference_texts,
    )
    seen, out = set(), []
    for f in flags:
        key = (f["type"], f["text"])
        if key not in seen:
            seen.add(key)
            out.append(f)
    return out


def has_blocking(flags: List[Dict[str, str]]) -> bool:
    return any(f.get("severity") == "blocking" for f in flags)


def feedback(flags: List[Dict[str, str]]) -> str:
    lines = [f"- {f['type']}: ...{f['text']}..." for f in flags if f.get("severity") == "blocking"]
    return (
        "Your previous draft broke the safety rules (no diagnosis, no dosing, no instructions to start, stop or "
        "change treatment):\n"
        + "\n".join(lines)
        + "\nRewrite the whole item WITHOUT these problems. Describe what the sources say in general terms only, "
        "and tell the reader to ask their doctor about their own situation."
    )
