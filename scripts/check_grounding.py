"""Screen generated education content against the passages it was written from.

    python scripts/check_grounding.py            # checks every item in the doctor review queue (N10)

For each pending item it reports
  * NUMBERS that appear in the text but nowhere in the source passages (statistics, thresholds, years)
  * SENTENCES whose words are mostly NOT found in any single source passage (English items only)

This is a screen, not a guarantee: it finds claims that have no support in the passages, but a
doctor must still read every item before approving it. Exit code 1 if anything is flagged.
"""
from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parent))
from ingest_corpus import read_env_key  # noqa: E402

STOP = set("""a an the and or but if of to in on at by for with from as is are was were be been being it its this that
these those can may might will would should could do does did not no yes so than then there their they them you your we
our he she his her who whom what which when where why how about into over under up down out more most some any all each
also very just only both such""".split())


def numbers(text: str) -> set[str]:
    return {n.replace(",", "") for n in re.findall(r"\d[\d,]*\.?\d*", text) if n.strip(",.")}


def words(text: str) -> set[str]:
    out = set()
    for w in re.findall(r"[a-zA-Z]+", text.lower()):
        if w in STOP or len(w) < 3:
            continue
        out.add(w[:-1] if w.endswith("s") and len(w) > 4 else w)
    return out


def sentences(text: str) -> list[str]:
    return [s.strip() for s in re.split(r"(?<=[.!?])\s+", text) if len(s.strip()) > 3]


def check_item(text: str, passages: list[str], language: str = "en", min_overlap: float = 0.6) -> dict:
    joined = " ".join(passages)
    src_numbers = numbers(joined)
    missing_numbers = sorted(n for n in numbers(text) if n not in src_numbers)
    weak = []
    if language == "en":
        pw = [words(p) for p in passages]
        for s in sentences(text):
            sw = words(s)
            if len(sw) < 4:
                continue
            best = max((len(sw & p) / len(sw) for p in pw), default=0.0)
            if best < min_overlap:
                weak.append((round(best, 2), s))
    return {"missing_numbers": missing_numbers, "weak_sentences": weak}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--base-url", default="http://127.0.0.1:8000")
    ap.add_argument("--min-overlap", type=float, default=0.6)
    args = ap.parse_args()
    c = httpx.Client(base_url=args.base_url, headers={"X-MedAssist-Key": read_env_key()}, timeout=60)
    r = c.post("/webhook/education-pending-list", json={"language": None, "limit": 50})
    if r.status_code != 200:
        sys.exit(f"[FAIL] N10 returned {r.status_code}: {r.text[:200]}")
    items = r.json()["items"]
    if not items:
        print("No pending items to check.")
        return
    flagged = 0
    for it in items:
        res = check_item(it["text"], [p["text"] for p in it["source_passages"]], it["language"], args.min_overlap)
        bad = res["missing_numbers"] or res["weak_sentences"]
        flagged += bool(bad)
        print(f"\n{'[CHECK]' if bad else '[ OK ]'} {it['content_id']} ({it['language']}) {it['title']}")
        if it["language"] != "en":
            print("        sentence check skipped for non-English text (numbers only)")
        if res["missing_numbers"]:
            print(f"        numbers NOT found in the sources: {res['missing_numbers']}")
        for score, s in res["weak_sentences"]:
            print(f"        weak support ({score}): {s}")
    print(f"\n{flagged} of {len(items)} item(s) need a closer look before approval.")
    sys.exit(1 if flagged else 0)


if __name__ == "__main__":
    main()