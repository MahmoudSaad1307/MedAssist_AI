import operator
import re

OPS = {
    ">=": operator.ge,
    ">": operator.gt,
    "<=": operator.le,
    "<": operator.lt,
    "==": operator.eq,
}

# Arabic: remove diacritics and the stretching character, unify letter variants
_AR_MARKS = re.compile("[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]")
_AR_MAP = str.maketrans({
    "\u0623": "\u0627",  # alef with hamza above -> alef
    "\u0625": "\u0627",  # alef with hamza below -> alef
    "\u0622": "\u0627",  # alef with madda -> alef
    "\u0649": "\u064A",  # alef maqsura -> yeh
    "\u0629": "\u0647",  # teh marbuta -> heh
})


def _norm(text: str) -> str:
    """Lowercase, straighten curly apostrophes, normalise Arabic, collapse spaces."""
    t = text.lower().replace("\u2019", "'").replace("\u2018", "'")
    t = _AR_MARKS.sub("", t).translate(_AR_MAP)
    return re.sub(r"\s+", " ", t).strip()


def rule_fires(rule: dict, observation: dict | None, answers: list[dict] | None) -> bool:
    cfg = rule.get("config") or {}
    kind = rule.get("rule_type")
    try:
        if kind == "threshold":
            if observation is None or observation["value"] is None:
                return False
            if _norm(str(observation["code"])) != _norm(str(cfg["code"])):
                return False
            return OPS[cfg["op"]](float(observation["value"]), float(cfg["value"]))

        if kind == "flag":
            return observation is not None and observation.get("flag") == cfg["flag"]

        if kind == "trend":
            return any(
                a["question_id"] == cfg["question_id"] and a["choice"] == cfg["choice"]
                for a in (answers or [])
            )

        if kind == "keyword":
            keywords = [_norm(k) for k in cfg["keywords"] if isinstance(k, str) and k.strip()]
            for a in answers or []:
                text = _norm(a["text"]) if a.get("text") else ""
                if text and any(k in text for k in keywords):
                    return True
            return False
    except (KeyError, TypeError, ValueError):
        # A badly written rule must never crash the safety check
        return False

    return False  # 'ai' rules are added later


def match_rules(rules: list[dict], observation: dict | None = None,
                answers: list[dict] | None = None) -> list[dict]:
    """Return the rules that fire. Pure function: no database, easy to test."""
    return [r for r in rules if rule_fires(r, observation, answers)]