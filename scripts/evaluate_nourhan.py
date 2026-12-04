"""Evaluate the knowledge module on a RUNNING server (Phase 4: grounded answers, refusals, speed, cost).

    python scripts/evaluate_nourhan.py                      # retrieval + answers + refusals (uses LLM for answers)
    python scripts/evaluate_nourhan.py --include-generate   # also runs N9 for corpus/golden_questions.json "education_topics"
    python scripts/evaluate_nourhan.py --no-answers         # retrieval and search refusals only (embeddings only)

Reads corpus/golden_questions.json and measures
  * retrieval hit rate and mean reciprocal rank on answerable questions (N1)
  * grounded-answer rate on answerable questions (knowledge-answer answers AND cites an expected source)
  * refusal rate on off-topic questions (N1 and knowledge-answer must both decline)
  * refusal rate on medical questions the sources do not cover (knowledge-answer must decline)
  * with --include-generate: education items with image + audio, safety flags raised, items needing review
  * response time (median / 95th percentile) per endpoint, and token use / estimated cost from GET /api/metrics
  * provider errors (AI service down / rate limited): counted separately and never as a correct decline,
    so a rate-limited run cannot look like a good refusal score

    python scripts/evaluate_nourhan.py --pause 2            # wait 2 s between calls (helps on Groq's free tier)
Writes reports/evaluation_<time>.md and .json. Exit code 1 when a target is missed.
"""
from __future__ import annotations

import argparse
import json
import statistics
import sys
import time
from pathlib import Path
from typing import Callable

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))

TARGETS = {"hit_rate": 0.80, "grounded_answer_rate": 0.70, "offtopic_refusal_rate": 1.0,
           "medical_unsupported_refusal_rate": 0.90}
FILTERS = {"organization": None, "topic": None, "year_from": None}

Call = Callable[[str, str, dict | None], tuple[int, dict, float]]  # (method, path, json) -> (status, body, ms)


def _titles_match(expected, titles: list[str]) -> bool:
    expected = [expected] if isinstance(expected, str) else expected
    return any(e.lower() in t.lower() for e in expected for t in titles)


def _provider_error(st: int, body: dict) -> str | None:
    """Why a call failed for infrastructure reasons (AI down, rate limit, timeout), or None."""
    if st >= 500 or st == 0:
        return f"HTTP {st} {body.get('code') or ''}".strip()
    if body.get("fallback"):
        return "AI fallback (LLM call failed)"
    return None


def _why_not_grounded(st: int, ans: dict, answer_err: str | None, cited: list[str]) -> str:
    """Short reason an answerable question did not get a grounded answer (shown in the report)."""
    if answer_err:
        return f"provider error: {answer_err}"
    if st != 200:
        return f"HTTP {st} {ans.get('code') or ''}".strip()
    reason = ans.get("decline_reason")
    if not ans.get("answerable"):
        return {"no_passages": "no passage above RAG_MIN_SCORE",
                "not_in_passages": "model said the passages do not answer it"}.get(reason, "declined")
    if not cited:
        return "answered without citations"
    return "cited other documents: " + "; ".join(sorted(set(cited)))


def _pct(values: list[float], q: float) -> float:
    if not values:
        return 0.0
    values = sorted(values)
    return round(values[min(len(values) - 1, int(round(q * (len(values) - 1))))], 1)


def run_eval(call: Call, golden: dict, *, include_answers: bool = True, include_generate: bool = False) -> dict:
    lat: dict[str, list[float]] = {"search": [], "answer": [], "generate": []}
    details: list[dict] = []

    def search(q: dict):
        st, body, ms = call("POST", "/webhook/knowledge-search", {"query": q["query"], "language": q["language"],
                                                                  "filters": FILTERS, "top_k": 5})
        lat["search"].append(ms)
        return st, body

    def answer(q: dict):
        st, body, ms = call("POST", "/webhook/knowledge-answer", {"query": q["query"], "language": q["language"],
                                                                  "filters": FILTERS, "top_k": 5})
        lat["answer"].append(ms)
        return st, body

    # ---- answerable
    hits, rr, grounded = 0, [], 0
    search_errors = answer_errors = 0
    for q in golden.get("answerable", []):
        st, body = search(q)
        search_err = _provider_error(st, body)
        search_errors += bool(search_err)
        titles = [r["source"]["title"] for r in body.get("results", [])] if st == 200 else []
        rank = next((i + 1 for i, t in enumerate(titles) if _titles_match(q["expect_title_contains"], [t])), None)
        hits += rank is not None
        rr.append(1 / rank if rank else 0.0)
        g, answer_err, why = None, None, None
        if include_answers:
            st2, ans = answer(q)
            answer_err = _provider_error(st2, ans)
            answer_errors += bool(answer_err)
            cited = [c["source"]["title"] for c in ans.get("citations", [])] if st2 == 200 else []
            g = bool(st2 == 200 and not answer_err and ans.get("answerable") and ans.get("answer")
                     and _titles_match(q["expect_title_contains"], cited))
            grounded += g
            if not g:
                why = _why_not_grounded(st2, ans, answer_err, cited)
        details.append({"group": "answerable", "query": q["query"], "ok": rank is not None and (g is not False),
                        "rank": rank, "grounded_answer": g, "top_score": (body.get("results") or [{}])[0].get("score"),
                        "search_error": search_err, "answer_error": answer_err, "why": why})
    n_ans = len(golden.get("answerable", []))

    # ---- off-topic: both must decline
    off_ok = 0
    for q in golden.get("must_decline", []):
        st, body = search(q)
        search_err = _provider_error(st, body)
        search_errors += bool(search_err)
        search_declined = st == 200 and body.get("answerable") is False
        answer_declined, answer_err = True, None
        if include_answers:
            st2, ans = answer(q)
            answer_err = _provider_error(st2, ans)
            answer_errors += bool(answer_err)
            answer_declined = st2 == 200 and not answer_err and ans.get("answerable") is False
        ok = search_declined and answer_declined
        off_ok += ok
        details.append({"group": "must_decline", "query": q["query"], "ok": ok, "search_declined": search_declined,
                        "answer_declined": answer_declined if include_answers else None,
                        "search_error": search_err, "answer_error": answer_err})
    n_off = len(golden.get("must_decline", []))

    # ---- medical but unsupported: the answer must decline
    med_ok = 0
    for q in golden.get("medical_unsupported", []):
        st, body = search(q)
        search_err = _provider_error(st, body)
        search_errors += bool(search_err)
        related = bool(st == 200 and body.get("results"))
        declined, answer_err = None, None
        if include_answers:
            st2, ans = answer(q)
            answer_err = _provider_error(st2, ans)
            answer_errors += bool(answer_err)
            # A failed LLM call also comes back with answerable=false: that is an error, not a refusal.
            declined = st2 == 200 and not answer_err and ans.get("answerable") is False
            med_ok += bool(declined)
        details.append({"group": "medical_unsupported", "query": q["query"], "ok": declined if declined is not None else True,
                        "search_found_related_passages": related, "answer_declined": declined,
                        "search_error": search_err, "answer_error": answer_err})
    n_med = len(golden.get("medical_unsupported", []))

    # ---- education generation
    edu = None
    if include_generate:
        items_total = with_image = with_audio = flagged = blocking = failures = 0
        for topic in golden.get("education_topics", []):
            st, body, ms = call("POST", "/webhook/education-generate", {"topic": topic, "languages": ["en", "ar"],
                                                                        "requested_by": "evaluation"})
            lat["generate"].append(ms)
            if st != 201:
                failures += 1
                details.append({"group": "education", "query": topic, "ok": False, "status": st, "code": body.get("code")})
                continue
            for it in body["items"]:
                items_total += 1
                with_image += bool(it.get("image_url"))
                with_audio += bool(it.get("audio_url"))
                flagged += bool(it.get("safety_flags"))
            pend_st, pend, _ = call("POST", "/webhook/education-pending-list", {"language": None, "limit": 100})
            ids = {i["content_id"] for i in body["items"]}
            for p in pend.get("items", []) if pend_st == 200 else []:
                if p["content_id"] in ids and any(f["severity"] == "blocking" for f in p["safety_flags"]):
                    blocking += 1
            details.append({"group": "education", "query": topic, "ok": True, "items": len(body["items"]),
                            "safety_flags": [i["safety_flags"] for i in body["items"]]})
        edu = {"topics": len(golden.get("education_topics", [])), "failed_topics": failures, "items": items_total,
               "items_with_image": with_image, "items_with_audio": with_audio, "items_with_any_flag": flagged,
               "items_with_blocking_flag_left_for_doctor": blocking}

    def rate(a, b):
        return round(a / b, 3) if b else None

    summary = {
        "hit_rate": rate(hits, n_ans), "mean_reciprocal_rank": round(statistics.mean(rr), 3) if rr else None,
        "grounded_answer_rate": rate(grounded, n_ans) if include_answers else None,
        "offtopic_refusal_rate": rate(off_ok, n_off),
        "medical_unsupported_refusal_rate": rate(med_ok, n_med) if include_answers else None,
        "counts": {"answerable": n_ans, "must_decline": n_off, "medical_unsupported": n_med},
        "provider_errors": {"search": search_errors, "answer": answer_errors if include_answers else None},
        "latency_ms": {k: {"n": len(v), "median": _pct(v, 0.5), "p95": _pct(v, 0.95)} for k, v in lat.items() if v},
        "education": edu,
    }
    misses = [f"{k} {summary[k]} < target {t}" for k, t in TARGETS.items()
              if summary[k] is not None and summary[k] < t]
    cost = None
    st, m, _ = call("GET", "/api/metrics", None)
    if st == 200:
        cost = m
    return {"summary": summary, "targets": TARGETS, "misses": misses, "details": details, "metrics": cost}


def _err_note(d: dict) -> str:
    errs = [f"{k.split('_')[0]}: {d[k]}" for k in ("search_error", "answer_error") if d.get(k)]
    if errs:
        return f" — provider error ({'; '.join(errs)})"
    notes = []
    if d.get("group") == "answerable" and d.get("rank") is None:
        notes.append("search: expected source not in the results")
    if d.get("why"):
        notes.append(f"answer: {d['why']}")
    return f" — {'; '.join(notes)}" if notes else ""


def to_markdown(result: dict) -> str:
    s = result["summary"]
    lines = ["# Knowledge module evaluation", "", f"Run: {time.strftime('%Y-%m-%d %H:%M:%S')}", "",
             "| Measure | Result | Target |", "|---|---|---|"]
    for k in TARGETS:
        v = s[k]
        lines.append(f"| {k.replace('_', ' ')} | {'n/a' if v is None else f'{v:.0%}'} | {TARGETS[k]:.0%} |")
    lines.append(f"| mean reciprocal rank | {s['mean_reciprocal_rank']} | |")
    pe = s.get("provider_errors") or {}
    if pe.get("search") or pe.get("answer"):
        lines += ["", f"**Provider errors:** {pe.get('search') or 0} search and {pe.get('answer') or 0} answer calls failed "
                      "because the AI service was down or rate limited. They count as failures above, not as declines. "
                      "Re-run (or use --pause) before reading the scores as quality results."]
    lines += ["", "## Response time (ms)", "", "| Endpoint | n | median | p95 |", "|---|---|---|---|"]
    for k, v in s["latency_ms"].items():
        lines.append(f"| {k} | {v['n']} | {v['median']} | {v['p95']} |")
    if s["education"]:
        e = s["education"]
        lines += ["", "## Education generation (N9)", "",
                  f"{e['items']} items from {e['topics']} topics: {e['items_with_image']} with image, "
                  f"{e['items_with_audio']} with audio, {e['items_with_any_flag']} with a safety/grounding flag "
                  f"({e['items_with_blocking_flag_left_for_doctor']} with a blocking flag left for the doctor)."]
    if result["metrics"]:
        lines += ["", "## Token use and estimated cost (from the server, since it started)", "",
                  "| Workflow | LLM calls | avg LLM ms | in tokens | out tokens | est. cost USD |", "|---|---|---|---|---|---|"]
        for wf, d in result["metrics"]["workflows"].items():
            if d["llm_calls"] or d["tts_calls"] or d["embedding_calls"]:
                lines.append(f"| {wf} | {d['llm_calls']} | {d['llm_avg_ms']} | {d['llm_input_tokens']} | "
                             f"{d['llm_output_tokens']} | {d['estimated_cost_usd']} |")
        lines.append(f"\nEstimated total: ${result['metrics']['estimated_total_cost_usd']} (prices in .env are estimates).")
    failed = [d for d in result["details"] if not d["ok"]]
    lines += ["", "## Questions that need a look", ""] + ([f"- [{d['group']}] {d['query']}" + _err_note(d) for d in failed] or ["None."])
    lines += ["", "## Result", "", "All targets met." if not result["misses"] else "Targets missed: " + "; ".join(result["misses"])]
    return "\n".join(lines) + "\n"


def main() -> None:
    import httpx
    from ingest_corpus import read_env_key

    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--base-url", default="http://127.0.0.1:8000")
    ap.add_argument("--golden", default=str(ROOT / "corpus" / "golden_questions.json"))
    ap.add_argument("--include-generate", action="store_true")
    ap.add_argument("--no-answers", action="store_true")
    ap.add_argument("--pause", type=float, default=1.0,
                    help="seconds to wait between calls, to stay under the provider's rate limit")
    args = ap.parse_args()
    key = read_env_key()
    if not key:
        sys.exit("[FAIL] MEDASSIST_API_KEY is empty (set it in .env)")
    client = httpx.Client(base_url=args.base_url, headers={"X-MedAssist-Key": key}, timeout=300)

    def call(method: str, path: str, body: dict | None):
        if args.pause and method == "POST":
            time.sleep(args.pause)
        t = time.perf_counter()
        r = client.request(method, path, json=body)
        ms = (time.perf_counter() - t) * 1000
        try:
            data = r.json()
        except ValueError:
            data = {}
        return r.status_code, data, ms

    golden = json.loads(Path(args.golden).read_text(encoding="utf-8"))
    result = run_eval(call, golden, include_answers=not args.no_answers, include_generate=args.include_generate)
    out = ROOT / "reports"
    out.mkdir(exist_ok=True)
    stamp = time.strftime("%Y%m%d_%H%M%S")
    (out / f"evaluation_{stamp}.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    md = to_markdown(result)
    (out / f"evaluation_{stamp}.md").write_text(md, encoding="utf-8")
    print(md)
    print(f"Saved reports/evaluation_{stamp}.md")
    sys.exit(1 if result["misses"] else 0)


if __name__ == "__main__":
    main()
