#!/usr/bin/env python3
"""Validate synthetic sample payloads against faithful strict mirrors of frontend Zod wire schemas."""
import json
import math
import re
from datetime import datetime, date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SAMPLES = ROOT / "samples"
WORKFLOWS = ROOT / "workflows"


def exact(obj, required, label):
    assert isinstance(obj, dict), f"{label}: expected object"
    assert set(obj) == set(required), f"{label}: keys differ; expected {sorted(required)}, got {sorted(obj)}"


def string(value, nullable=False, nonempty=False):
    return value is None if nullable and value is None else isinstance(value, str) and (not nonempty or bool(value))


def finite(value, nullable=False):
    return value is None if nullable and value is None else isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def iso_datetime(value):
    if not isinstance(value, str): return False
    try: datetime.fromisoformat(value.replace("Z", "+00:00")); return bool(re.search(r"[+-]\d\d:\d\d$", value))
    except ValueError: return False


def validate_document(x):
    keys = {"document_id","patient_id","file_name","size_bytes","category","status","uploaded_at","page_count","error_message"}; exact(x, keys, "MedicalDocument")
    assert all(string(x[k], nonempty=True) for k in ("document_id","patient_id","file_name"))
    assert isinstance(x["size_bytes"], int) and x["size_bytes"] >= 0
    assert x["category"] in {"laboratory","imaging","medication","clinical_history"}
    assert x["status"] in {"uploaded","processing","needs_review","validated","failed"}
    assert iso_datetime(x["uploaded_at"])
    assert x["page_count"] is None or isinstance(x["page_count"], int) and x["page_count"] > 0
    assert string(x["error_message"], nullable=True)


def validate_extraction(x):
    keys = {"result_id","document_id","patient_id","test_name","canonical_test_key","report_date","extracted","reference_range","source_page","source_excerpt","confidence","is_uncertain","review","version"}; exact(x, keys, "LabExtraction")
    for k in ("result_id","document_id","patient_id","test_name"): assert string(x[k], nonempty=True)
    assert string(x["canonical_test_key"], nullable=True, nonempty=True)
    assert x["report_date"] is None or (re.fullmatch(r"\d{4}-\d{2}-\d{2}", x["report_date"]) and date.fromisoformat(x["report_date"]).isoformat() == x["report_date"])
    exact(x["extracted"], {"value_text","value_number","unit"}, "extracted")
    assert string(x["extracted"]["value_text"]); assert finite(x["extracted"]["value_number"], True); assert string(x["extracted"]["unit"], True, True)
    exact(x["reference_range"], {"low","high","text"}, "reference_range")
    assert finite(x["reference_range"]["low"], True) and finite(x["reference_range"]["high"], True) and string(x["reference_range"]["text"], True)
    assert isinstance(x["source_page"], int) and x["source_page"] > 0 and string(x["source_excerpt"])
    assert x["confidence"] is None or finite(x["confidence"]) and 0 <= x["confidence"] <= 1
    assert isinstance(x["is_uncertain"], bool)
    r=x["review"]; exact(r,{"status","verified","flag_reason","acknowledged_uncertain","reviewed_by","reviewed_at"},"review")
    assert r["status"] in {"pending","verified","corrected","flagged"}
    assert isinstance(r["acknowledged_uncertain"], bool)
    for k in ("flag_reason","reviewed_by"): assert string(r[k], True)
    assert r["reviewed_at"] is None or iso_datetime(r["reviewed_at"])
    if r["verified"] is not None:
        exact(r["verified"],{"value_number","unit","low","high"},"verified")
        assert finite(r["verified"]["value_number"],True) and string(r["verified"]["unit"],True,True) and finite(r["verified"]["low"],True) and finite(r["verified"]["high"],True)
    assert isinstance(x["version"], int) and x["version"] > 0


def validate_observation(x):
    exact(x,{"observation_id","patient_id","document_id","result_id","canonical_test_key","test_name","value_number","unit","low","high","observed_on","range_status"},"ValidatedObservation")
    for k in ("observation_id","patient_id","document_id","result_id","canonical_test_key","test_name","unit"): assert string(x[k], nonempty=True)
    assert finite(x["value_number"]) and finite(x["low"],True) and finite(x["high"],True)
    assert re.fullmatch(r"\d{4}-\d{2}-\d{2}",x["observed_on"]) and date.fromisoformat(x["observed_on"]).isoformat() == x["observed_on"]
    assert x["range_status"] in {"below_range","within_range","above_range","unknown"}


def validate_source(x):
    exact(x,{"document_id","title","organization","year","page","topic","url"},"Source")
    for k in ("document_id","title","organization","topic"): assert string(x[k], nonempty=True)
    assert isinstance(x["year"],int) and (x["page"] is None or isinstance(x["page"],int) and x["page"] > 0)
    assert x["url"] is None or isinstance(x["url"],str) and re.match(r"^[a-zA-Z][a-zA-Z0-9+.-]*://", x["url"])


def validate_explanation(x):
    exact(x,{"explanation_id","patient_id","document_id","language","text","sources","review_status","reviewed_by","reviewed_at"},"Explanation")
    for k in ("explanation_id","patient_id","document_id"): assert string(x[k], nonempty=True)
    assert string(x["text"])
    assert x["language"] in {"en","ar"} and x["review_status"] in {"pending","approved","rejected"}
    assert isinstance(x["sources"],list)
    for source in x["sources"]: validate_source(source)
    assert string(x["reviewed_by"],True) and (x["reviewed_at"] is None or iso_datetime(x["reviewed_at"]))


POSTMAN_HAPPY_KEYS = {
    "process": {"document_id", "status"}, "list": {"items", "total"},
    "get": {"document_id", "patient_id", "status"}, "retry": {"document_id", "status"},
    "analyze": {"document_id", "status"}, "read": {"items"},
    "review": {"result_id", "review_status", "version"},
    "trend": {"observations", "text_alternative"},
    "generate": {"explanation_id", "review_status", "generation_status"},
    "explanation_read": {"explanation_id", "document_id", "patient_id", "review_status", "reviewed_by", "reviewed_at", "text_en", "text_ar", "sources", "generation_status"},
    "decide": {"explanation_id", "review_status"},
}

def validate_postman_examples():
    failures=[]; checked=0
    for path in sorted(WORKFLOWS.glob("*.postman_collection.json")):
        collection=json.loads(path.read_text(encoding="utf-8"))
        for folder in collection.get("item",[]):
            op=folder.get("name")
            if op not in POSTMAN_HAPPY_KEYS:
                failures.append(f"{path.name}/{op}: unknown operation"); continue
            happy=[]
            for request in folder.get("item",[]):
                scripts=request.get("event",[])
                joined=" ".join(" ".join(e.get("script",{}).get("exec",[])) for e in scripts)
                if "pm.response.to.have.status" not in joined or "closed response shape" not in joined or "not.be.an('array')" not in joined:
                    failures.append(f"{path.name}/{op}/{request.get('name')}: missing status/object/closed-shape assertions")
                for example in request.get("response",[]):
                    try: body=json.loads(example.get("body",""))
                    except Exception as exc: failures.append(f"{path.name}/{op}: invalid response example ({exc})"); continue
                    assert isinstance(body,dict), f"{op}: example must be one JSON object"
                    assert set(body)==POSTMAN_HAPPY_KEYS[op], f"{op}: expected {sorted(POSTMAN_HAPPY_KEYS[op])}, got {sorted(body)}"
                    expected_match=re.search(r"eql\((\[[^\]]*\])\)",joined)
                    if expected_match:
                        declared=json.loads(expected_match.group(1))
                        assert set(body)==set(declared), f"{op}: example keys differ from request assertion; expected {sorted(declared)}, got {sorted(body)}"
                    checked+=1
                    if example.get("code") not in {200,202}: failures.append(f"{path.name}/{op}: happy example must use 200/202")
                    happy.append(request.get("name"))
            if not happy: failures.append(f"{path.name}/{op}: missing happy-path response example")
            if op in {"list","get"} and any("AI unavailable" in r.get("name","") for r in folder.get("item",[])):
                failures.append(f"{path.name}/{op}: irrelevant AI failure case")
    if failures:
        for item in failures: print("FAIL Postman:",item)
    else: print(f"PASS Postman happy-path response examples: {checked} strict JSON object(s); operation-specific folders and closed response shapes")
    return failures


def main():
    validators={"medical_document.json":validate_document,"lab_extraction.json":validate_extraction,"validated_observation.json":validate_observation,"explanation.json":validate_explanation}
    failures=[]
    for filename, validator in validators.items():
        path=SAMPLES/filename
        try: validator(json.loads(path.read_text(encoding="utf-8"))); print(f"PASS {filename}")
        except Exception as exc: failures.append((filename,str(exc))); print(f"FAIL {filename}: {exc}")
    failures.extend(validate_postman_examples())
    return 1 if failures else 0

if __name__ == "__main__": raise SystemExit(main())
