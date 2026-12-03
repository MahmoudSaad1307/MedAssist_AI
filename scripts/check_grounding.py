"""Screen generated education content against the passages it was written from.

    python scripts/check_grounding.py            # checks every item in the doctor review queue (N10)

For each pending item it reports
  * NUMBERS that appear in the text but nowhere in the source passages (statistics, thresholds, years)
  * SENTENCES whose words are mostly NOT found in any single source passage written in the same language
  * DOSING, DIAGNOSIS or treatment-change wording (English and Arabic)

This is a screen, not a guarantee: it finds claims that have no support in the passages, but a
doctor must still read every item before approving it. Exit code 1 if anything is flagged.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parent))
import _bootstrap  # noqa: F401,E402  (puts the project root on sys.path)
from ingest_corpus import read_env_key  # noqa: E402

from app.services import safety  # noqa: E402  (same screen the server runs when it generates content)


def check_item(text: str, passages: list[str], language: str = "en", min_overlap: float = 0.6) -> dict:
    flags = safety.screen_blocking(text, language) + safety.screen_grounding(text, passages, min_overlap=min_overlap)
    return {"missing_numbers": [f["text"] for f in flags if f["type"] == "unsupported_number"],
            "weak_sentences": [(0.0, f["text"]) for f in flags if f["type"] == "weak_support"],
            "blocking": [f for f in flags if f["severity"] == "blocking"]}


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
        bad = res["missing_numbers"] or res["weak_sentences"] or res["blocking"]
        flagged += bool(bad)
        print(f"\n{'[CHECK]' if bad else '[ OK ]'} {it['content_id']} ({it['language']}) {it['title']}")
        for f in res["blocking"]:
            print(f"        BLOCKING {f['type']}: ...{f['text']}...")
        if res["missing_numbers"]:
            print(f"        numbers NOT found in the sources: {res['missing_numbers']}")
        for score, s in res["weak_sentences"]:
            print(f"        {s}")
    print(f"\n{flagged} of {len(items)} item(s) need a closer look before approval.")
    sys.exit(1 if flagged else 0)


if __name__ == "__main__":
    main()