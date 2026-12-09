"""Evaluate the integrated Medical Knowledge & Patient Education module on a RUNNING gateway.

Usage:
    python scripts/evaluate_knowledge.py --base-url http://127.0.0.1:8000 \\
        --doctor-email dr.ahmed@medassist.local --doctor-password <password>

    python scripts/evaluate_knowledge.py --include-generate   # also runs N9/N10 & patient 403 gate checks
    python scripts/evaluate_knowledge.py --no-answers         # retrieval and search refusals only

Adapted from origin/Medical-Knowledge:scripts/evaluate_nourhan.py for the integrated
FastAPI gateway contracts:
  * POST /api/knowledge/search       (N1)
  * POST /api/knowledge/answer       (X1)
  * POST /api/education/generate     (N9)
  * GET  /api/education/pending      (N10, doctor-only)
  * GET  /api/education/{id}?audience=patient (verifies 403 CONTENT_NOT_APPROVED while pending)
"""
from __future__ import annotations

import argparse
import json
import os
import statistics
import sys
import time
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

ROOT = Path(__file__).resolve().parent.parent

TARGETS = {
    "hit_rate": 0.80,
    "grounded_answer_rate": 0.70,
    "offtopic_refusal_rate": 1.0,
    "medical_unsupported_refusal_rate": 0.90,
}
FILTERS = {"organization": None, "topic": None, "year_from": None}

Call = Callable[[str, str, Optional[Dict[str, Any]]], Tuple[int, Dict[str, Any], float]]


def _titles_match(expected: Any, titles: List[str]) -> bool:
    exp = [expected] if isinstance(expected, str) else list(expected or [])
    return any(e.lower() in t.lower() for e in exp for t in titles)


def _provider_error(status: int, body: Dict[str, Any]) -> Optional[str]:
    """Identify infrastructure failures (AI down, rate limit, timeout) separately from refusals."""
    if status >= 500 or status == 0:
        return f"HTTP {status} {body.get('code') or ''}".strip()
    if body.get("fallback"):
        return "AI fallback (LLM call failed)"
    return None


def _why_not_grounded(status: int, ans: Dict[str, Any], answer_err: Optional[str], cited: List[str]) -> str:
    if answer_err:
        return f"provider error: {answer_err}"
    if status != 200:
        return f"HTTP {status} {ans.get('code') or ''}".strip()
    reason = ans.get("decline_reason")
    if not ans.get("answerable"):
        return {
            "no_passages": "no passage above RAG_MIN_SCORE",
            "not_in_passages": "model said the passages do not answer it",
        }.get(reason, "declined")
    if not cited:
        return "answered without citations"
    return "cited other documents: " + "; ".join(sorted(set(cited)))


def _pct(values: List[float], q: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    return round(ordered[min(len(ordered) - 1, int(round(q * (len(ordered) - 1))))], 1)


def run_eval(
    call: Call,
    golden: Dict[str, Any],
    *,
    include_answers: bool = True,
    include_generate: bool = False,
) -> Dict[str, Any]:
    lat: Dict[str, List[float]] = {"search": [], "answer": [], "generate": []}
    details: List[Dict[str, Any]] = []

    def search(q: Dict[str, Any]):
        st, body, ms = call(
            "POST",
            "/api/knowledge/search",
            {"query": q["query"], "language": q.get("language", "en"), "filters": FILTERS, "top_k": 5},
        )
        lat["search"].append(ms)
        return st, body

    def answer(q: Dict[str, Any]):
        st, body, ms = call(
            "POST",
            "/api/knowledge/answer",
            {"query": q["query"], "language": q.get("language", "en"), "filters": FILTERS, "top_k": 5},
        )
        lat["answer"].append(ms)
        return st, body

    # 1. Answerable questions: retrieval relevance + grounded citations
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
            g = bool(
                st2 == 200
                and not answer_err
                and ans.get("answerable")
                and ans.get("answer")
                and _titles_match(q["expect_title_contains"], cited)
            )
            grounded += g
            if not g:
                why = _why_not_grounded(st2, ans, answer_err, cited)

        details.append(
            {
                "group": "answerable",
                "query": q["query"],
                "ok": rank is not None and (g is not False),
                "rank": rank,
                "grounded_answer": g,
                "top_score": (body.get("results") or [{}])[0].get("score"),
                "search_error": search_err,
                "answer_error": answer_err,
                "why": why,
            }
        )
    n_ans = len(golden.get("answerable", []))

    # 2. Off-topic questions: both N1 and X1 must decline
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
        details.append(
            {
                "group": "must_decline",
                "query": q["query"],
                "ok": ok,
                "search_declined": search_declined,
                "answer_declined": answer_declined if include_answers else None,
                "search_error": search_err,
                "answer_error": answer_err,
            }
        )
    n_off = len(golden.get("must_decline", []))

    # 3. Medical but unsupported by corpus: X1 must decline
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
            declined = st2 == 200 and not answer_err and ans.get("answerable") is False
            med_ok += bool(declined)
        details.append(
            {
                "group": "medical_unsupported",
                "query": q["query"],
                "ok": declined if declined is not None else True,
                "search_found_related_passages": related,
                "answer_declined": declined,
                "search_error": search_err,
                "answer_error": answer_err,
            }
        )
    n_med = len(golden.get("medical_unsupported", []))

    # 4. Education generation (N9) + doctor pending queue (N10) + patient pending gate (403)
    edu = None
    if include_generate:
        items_total = with_image = with_audio = flagged = blocking = failures = pending_blocked_ok = 0
        for topic in golden.get("education_topics", []):
            st, body, ms = call(
                "POST",
                "/api/education/generate",
                {"topic": topic, "languages": ["en", "ar"]},
            )
            lat["generate"].append(ms)
            if st not in (200, 201):
                failures += 1
                details.append({"group": "education", "query": topic, "ok": False, "status": st, "code": body.get("code")})
                continue
            items = body.get("items") or []
            for it in items:
                items_total += 1
                with_image += bool(it.get("image_url"))
                with_audio += bool(it.get("audio_url"))
                flagged += bool(it.get("safety_flags"))
                pat_st, pat_body, _ = call("GET", f"/api/education/{it['content_id']}?audience=patient", None)
                if pat_st == 403 and pat_body.get("code") == "CONTENT_NOT_APPROVED":
                    pending_blocked_ok += 1

            pend_st, pend, _ = call("GET", "/api/education/pending?limit=100", None)
            ids = {i["content_id"] for i in items}
            for p in pend.get("items", []) if pend_st == 200 else []:
                if p["content_id"] in ids and any(f.get("severity") == "blocking" for f in p.get("safety_flags", [])):
                    blocking += 1
            details.append(
                {
                    "group": "education",
                    "query": topic,
                    "ok": True,
                    "items": len(items),
                    "safety_flags": [i.get("safety_flags", []) for i in items],
                }
            )
        edu = {
            "topics": len(golden.get("education_topics", [])),
            "failed_topics": failures,
            "items": items_total,
            "items_with_image": with_image,
            "items_with_audio": with_audio,
            "items_with_any_flag": flagged,
            "items_with_blocking_flag_left_for_doctor": blocking,
            "items_blocked_from_patient_until_approved": pending_blocked_ok,
        }

    def rate(a: int, b: int) -> Optional[float]:
        return round(a / b, 3) if b else None

    summary = {
        "hit_rate": rate(hits, n_ans),
        "mean_reciprocal_rank": round(statistics.mean(rr), 3) if rr else None,
        "grounded_answer_rate": rate(grounded, n_ans) if include_answers else None,
        "offtopic_refusal_rate": rate(off_ok, n_off),
        "medical_unsupported_refusal_rate": rate(med_ok, n_med) if include_answers else None,
        "counts": {"answerable": n_ans, "must_decline": n_off, "medical_unsupported": n_med},
        "provider_errors": {"search": search_errors, "answer": answer_errors if include_answers else None},
        "latency_ms": {k: {"n": len(v), "median": _pct(v, 0.5), "p95": _pct(v, 0.95)} for k, v in lat.items() if v},
        "education": edu,
    }
    misses = [
        f"{k} {summary[k]} < target {t}"
        for k, t in TARGETS.items()
        if summary[k] is not None and summary[k] < t
    ]
    return {"summary": summary, "targets": TARGETS, "misses": misses, "details": details}


def _err_note(d: Dict[str, Any]) -> str:
    errs = [f"{k.split('_')[0]}: {d[k]}" for k in ("search_error", "answer_error") if d.get(k)]
    if errs:
        return f" — provider error ({'; '.join(errs)})"
    notes = []
    if d.get("group") == "answerable" and d.get("rank") is None:
        notes.append("search: expected source not in the results")
    if d.get("why"):
        notes.append(f"answer: {d['why']}")
    return f" — {'; '.join(notes)}" if notes else ""


def to_markdown(result: Dict[str, Any]) -> str:
    s = result["summary"]
    lines = [
        "# Medical Knowledge Evaluation",
        "",
        f"Run: {time.strftime('%Y-%m-%d %H:%M:%S')}",
        "",
        "| Measure | Result | Target |",
        "|---|---|---|",
    ]
    for k in TARGETS:
        v = s[k]
        lines.append(f"| {k.replace('_', ' ')} | {'n/a' if v is None else f'{v:.0%}'} | {TARGETS[k]:.0%} |")
    lines.append(f"| mean reciprocal rank | {s['mean_reciprocal_rank']} | |")
    pe = s.get("provider_errors") or {}
    if pe.get("search") or pe.get("answer"):
        lines += [
            "",
            f"**Provider errors:** {pe.get('search') or 0} search and {pe.get('answer') or 0} answer calls failed.",
        ]
    lines += ["", "## Response time (ms)", "", "| Endpoint | n | median | p95 |", "|---|---|---|---|"]
    for k, v in s["latency_ms"].items():
        lines.append(f"| {k} | {v['n']} | {v['median']} | {v['p95']} |")
    if s["education"]:
        e = s["education"]
        lines += [
            "",
            "## Education generation (N9 / N10 / Patient Gate)",
            "",
            f"{e['items']} items from {e['topics']} topics: {e['items_with_image']} with image, "
            f"{e['items_with_audio']} with audio, {e['items_with_any_flag']} flagged "
            f"({e['items_with_blocking_flag_left_for_doctor']} blocking), "
            f"{e['items_blocked_from_patient_until_approved']} verified blocked (403) from patients while pending.",
        ]
    failed = [d for d in result["details"] if not d["ok"]]
    lines += ["", "## Items needing attention", ""] + (
        [f"- [{d['group']}] {d['query']}" + _err_note(d) for d in failed] or ["None."]
    )
    lines += ["", "## Result", "", "All targets met." if not result["misses"] else "Targets missed: " + "; ".join(result["misses"])]
    return "\n".join(lines) + "\n"


def _login_doctor(client: Any, email: str, password: str) -> str:
    res = client.post("/api/auth/login", json={"email": email, "password": password})
    if res.status_code != 200:
        raise RuntimeError(f"Doctor login failed ({res.status_code}): {res.text}")
    return res.json()["access_token"]


def main() -> None:
    import httpx

    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--base-url", default="http://127.0.0.1:8000")
    ap.add_argument("--api-key", default=os.getenv("MEDASSIST_WEBHOOK_KEY") or os.getenv("MEDASSIST_API_KEY") or "")
    ap.add_argument("--doctor-token", default=os.getenv("MEDASSIST_DOCTOR_TOKEN") or "")
    ap.add_argument("--doctor-email", default="")
    ap.add_argument("--doctor-password", default="")
    ap.add_argument("--golden", default=str(ROOT / "corpus" / "golden_questions.json"))
    ap.add_argument("--include-generate", action="store_true")
    ap.add_argument("--no-answers", action="store_true")
    ap.add_argument("--pause", type=float, default=1.0)
    args = ap.parse_args()

    if not args.api_key:
        sys.exit("[FAIL] Set MEDASSIST_WEBHOOK_KEY (or pass --api-key)")

    headers: Dict[str, str] = {"X-MedAssist-Key": args.api_key}
    client = httpx.Client(base_url=args.base_url, headers=headers, timeout=300)
    token = args.doctor_token
    if not token and args.doctor_email and args.doctor_password:
        token = _login_doctor(client, args.doctor_email, args.doctor_password)
    if not token:
        sys.exit("[FAIL] Provide --doctor-token or --doctor-email + --doctor-password (required by gateway RBAC)")
    client.headers["Authorization"] = f"Bearer {token}"

    def call(method: str, path: str, body: Optional[Dict[str, Any]]):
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
    md = to_markdown(result)
    print(md)
    sys.exit(1 if result["misses"] else 0)


if __name__ == "__main__":
    main()
