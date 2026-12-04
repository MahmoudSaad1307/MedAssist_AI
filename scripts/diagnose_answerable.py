"""Show WHY answerable golden questions fail grounding.  Put in scripts/ and run with the server up:

    python scripts/diagnose_answerable.py            # only the questions the last report flagged
    python scripts/diagnose_answerable.py --all      # every answerable question

For each question it prints: the top retrieved titles with scores, whether the answer endpoint
accepted or declined, which sources it cited, and a verdict that tells you which fix to apply.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parent))
from evaluate_nourhan import FILTERS, ROOT, _titles_match  # noqa: E402
from ingest_corpus import read_env_key  # noqa: E402


def flagged_from_last_report() -> set[str]:
    reports = sorted((ROOT / "reports").glob("evaluation_*.json"))
    if not reports:
        return set()
    data = json.loads(reports[-1].read_text(encoding="utf-8"))
    return {d["query"] for d in data["details"] if d["group"] == "answerable" and not d["ok"]}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base-url", default="http://127.0.0.1:8000")
    ap.add_argument("--all", action="store_true")
    args = ap.parse_args()
    c = httpx.Client(base_url=args.base_url, headers={"X-MedAssist-Key": read_env_key()}, timeout=120)
    golden = json.loads((ROOT / "corpus" / "golden_questions.json").read_text(encoding="utf-8"))
    only = None if args.all else flagged_from_last_report()

    for q in golden["answerable"]:
        if only is not None and q["query"] not in only:
            continue
        body = {"query": q["query"], "language": q["language"], "filters": FILTERS, "top_k": 5}
        s = c.post("/webhook/knowledge-search", json=body).json()
        a = c.post("/webhook/knowledge-answer", json=body).json()
        results = s.get("results", [])
        titles = [r["source"]["title"] for r in results]
        cited = [x["source"]["title"] for x in a.get("citations", [])]
        retrieved_ok = _titles_match(q["expect_title_contains"], titles)
        cited_ok = _titles_match(q["expect_title_contains"], cited)

        print(f"\n### {q['query']}   (expect: {q['expect_title_contains']})")
        for i, r in enumerate(results, 1):
            print(f"  {i}. {r['score']:.3f}  {r['source']['title'][:70]}  [{r['source']['topic']}]")
        if not results:
            print("  (nothing above RAG_MIN_SCORE)")
        print(f"  answer: answerable={a.get('answerable')}  cited={cited}")
        if a.get("answer"):
            print(f"  text:   {a['answer'][:200]}")

        if not results:
            verdict = "RETRIEVAL: nothing above RAG_MIN_SCORE -> lower it a little, or fix query/doc language mismatch"
        elif not retrieved_ok:
            verdict = "RETRIEVAL: expected source not in top 5 -> chunking, translation of query, or missing document"
        elif not a.get("answerable"):
            verdict = "LLM DECLINED although the source was retrieved -> loosen ANSWER_SYSTEM (allow partial answers)"
        elif not cited_ok:
            verdict = "WRONG CITATION: answered, but cited another source (e.g. the Arabic twin) -> check the golden expectation"
        else:
            verdict = "OK now (flaky? run again)"
        print(f"  => {verdict}")


if __name__ == "__main__":
    main()
