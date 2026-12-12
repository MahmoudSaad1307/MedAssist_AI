"""Measure the real extraction pipeline on generated SYNTHETIC reports.

Usage (from the repository root):  py scripts/accuracy_pipeline.py
Writes docs/ACCURACY_REPORT.md. Exit code 1 if any wrong or invented row was NOT marked uncertain.
Covers the PDF reader, OCR (when installed) and the rule parser. The AI fallback is off.
"""
from __future__ import annotations

import asyncio
import io
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "gateway"))

from services.medical_records.extraction import build_lab_rows  # noqa: E402
from services.medical_records.lab_logic import normalize_unit  # noqa: E402
from services.medical_records.text_extraction import ExtractionError, extract_pages  # noqa: E402

ANY = object()  # field not checked


def row(name, value, number, unit, low, high):
    return {"test_name": name, "value_text": value, "value_number": number,
            "unit": unit, "range_low": low, "range_high": high}


# (case id, lines as printed, rows a correct reader would return)
CASES = [
    ("standard", [
        "Hemoglobin 13.8 g/dL; reference 12.0 - 16.0",
        "Glucose 92 mg/dL (70 - 99)",
        "Creatinine: 0.9 mg/dL; ref 0.6 - 1.2",
    ], [
        row("Hemoglobin", "13.8", 13.8, "g/dL", 12.0, 16.0),
        row("Glucose", "92", 92, "mg/dL", 70, 99),
        row("Creatinine", "0.9", 0.9, "mg/dL", 0.6, 1.2),
    ]),
    ("awkward_numbers", [
        "White cell count 7,500 /uL; reference 4000 - 11000",
        "CRP <0.5 mg/L; reference 0 - 5",
        "Potassium 4,1 mmol/L; reference 3.5 - 5.1",
    ], [
        row("White cell count", "7,500", 7500, "/uL", 4000, 11000),
        row("CRP", "<0.5", ANY, "mg/L", 0, 5),
        row("Potassium", "4,1", 4.1, "mmol/L", 3.5, 5.1),
    ]),
    ("layouts_and_noise", [
        "Patient age 45 years",
        "Sodium 140 mmol/L 135 - 145",
        "Urine nitrite Negative",
        "TSH 6.2 H mIU/L; reference 0.4 - 4.0",
    ], [
        row("Sodium", "140", 140, "mmol/L", 135, 145),
        row("Urine nitrite", "Negative", None, None, None, None),
        row("TSH", "6.2", 6.2, "mIU/L", 0.4, 4.0),
    ]),
]
HEADER = ["SYNTHETIC TEST REPORT", "Report date: 2026-11-06"]


def make_pdf(lines):
    """Smallest one-page text PDF; ASCII only, so no extra dependency is needed."""
    def escape(text):
        return text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")

    body = "BT /F1 12 Tf 50 780 Td 20 TL " + " ".join(f"({escape(l)}) Tj T*" for l in lines) + " ET"
    objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
        f"<< /Length {len(body)} >>\nstream\n{body}\nendstream",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    out, offsets = "%PDF-1.4\n", []
    for index, obj in enumerate(objects, start=1):
        offsets.append(len(out))
        out += f"{index} 0 obj\n{obj}\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n"
    out += "".join(f"{offset:010d} 00000 n \n" for offset in offsets)
    out += f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF"
    return out.encode("ascii")


def make_png(lines):
    from PIL import Image, ImageDraw, ImageFont

    image = Image.new("RGB", (1400, 80 + 70 * len(lines)), "white")
    draw = ImageDraw.Draw(image)
    font = ImageFont.load_default(size=36)  # needs Pillow 10.1 or newer
    for index, line in enumerate(lines):
        draw.text((50, 40 + 70 * index), line, fill="black", font=font)
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()


def expected_value(field, value):
    return normalize_unit(value) if field == "unit" else value


async def evaluate(data, mime, expected):
    pages = extract_pages(data, mime)
    rows = (await build_lab_rows(pages, "2026-11-06", allow_ai=False))[0]
    remaining = list(rows)
    correct, problems = 0, []
    for want in expected:
        got = next((r for r in remaining if r["test_name"].lower() == want["test_name"].lower()), None)
        if got is None:
            problems.append(("missed", want["test_name"], "no row", False))
            continue
        remaining.remove(got)
        wrong = [f"{field}: expected {value!r}, got {got[field]!r}"
                 for field, value in want.items()
                 if field != "test_name" and value is not ANY and got[field] != expected_value(field, value)]
        if wrong:
            problems.append(("wrong", want["test_name"], "; ".join(wrong), not got["is_uncertain"]))
        else:
            correct += 1
    for extra in remaining:
        problems.append(("unexpected", extra["test_name"], f"value {extra['value_text']}", not extra["is_uncertain"]))
    return correct, problems


async def main():
    lines_out, total, correct_total, confident, skipped = [], 0, 0, 0, []
    for case_id, lines, expected in CASES:
        for kind, build, mime in (("pdf", make_pdf, "application/pdf"), ("png", make_png, "image/png")):
            name = f"{case_id} ({kind})"
            try:
                correct, problems = await evaluate(build(HEADER + lines), mime, expected)
            except ExtractionError as error:
                skipped.append(f"{name}: {error.code}")
                continue
            total += len(expected)
            correct_total += correct
            confident += sum(1 for p in problems if p[3])
            lines_out += [f"## {name}", "", f"Correct rows: {correct} of {len(expected)}", ""]
            for outcome, test, detail, is_confident in problems:
                flag = "NOT FLAGGED" if is_confident else "flagged or absent"
                lines_out.append(f"- {outcome}: {test} - {detail} ({flag})")
            lines_out.append("")
    summary = [
        "# Extraction accuracy (synthetic reports, rule parser only)", "",
        "Engineering measurement on a small generated set. Not a clinical quality assessment.", "",
        f"- Correct rows: {correct_total} of {total}",
        f"- Wrong or invented rows NOT marked uncertain (target 0): {confident}",
        f"- Cases not run: {', '.join(skipped) or 'none'}", "",
    ]
    output = ROOT / "docs" / "ACCURACY_REPORT.md"
    output.parent.mkdir(exist_ok=True)
    output.write_text("\n".join(summary + lines_out), encoding="utf-8")
    print("\n".join(summary))
    return 1 if confident or total == 0 else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
