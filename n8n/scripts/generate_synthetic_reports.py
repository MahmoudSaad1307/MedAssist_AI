#!/usr/bin/env python3
"""Generate synthetic lab-report PDFs/images from the repository's ground-truth JSON."""
from __future__ import annotations
import json
import random
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'n8n' / 'fixtures'
GT = ROOT / 'scripts' / 'ocr-fixtures'
FONT_PATHS = [
    Path('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'),
    Path('/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf'),
]
FONT_PATH = next((p for p in FONT_PATHS if p.exists()), None)


def load_gt(name: str) -> dict:
    return json.loads((GT / name).read_text(encoding='utf-8'))


def register_pdf_font() -> str:
    if FONT_PATH:
        pdfmetrics.registerFont(TTFont('MedAssistFixture', str(FONT_PATH)))
        return 'MedAssistFixture'
    return 'Helvetica'


def report_lines(ground_truth: dict) -> list[str]:
    lines = []
    for test in ground_truth['tests']:
        lines.append(test['source_excerpt'])
    return lines


def make_selectable_pdf(path: Path, title: str, pages: list[list[str]], bilingual=False):
    font = register_pdf_font()
    pdf = canvas.Canvas(str(path), pagesize=A4)
    width, height = A4
    for page_number, lines in enumerate(pages, start=1):
        pdf.setFont(font, 17)
        pdf.drawString(48, height - 58, title)
        pdf.setFont(font, 9)
        pdf.drawString(48, height - 78, 'Synthetic patient record | Patient DEMO-001 | 2026-11-06')
        if bilingual:
            pdf.drawString(48, height - 96, 'تقرير معمل اصطناعي | Laboratory report')
        y = height - 140
        pdf.setFont(font, 12)
        for line in lines:
            pdf.drawString(48, y, line)
            y -= 34
        pdf.setFont(font, 8)
        pdf.drawString(48, 38, f'Synthetic training fixture — page {page_number}')
        pdf.showPage()
    pdf.save()


def font(size: int):
    if FONT_PATH:
        return ImageFont.truetype(str(FONT_PATH), size)
    return ImageFont.load_default()


def draw_report(lines: list[str], title: str, bilingual=False, size=(1600, 1100)) -> Image.Image:
    image = Image.new('RGB', size, 'white')
    draw = ImageDraw.Draw(image)
    draw.text((95, 70), title, font=font(42), fill=(20, 30, 45))
    draw.text((95, 135), 'Synthetic patient record | Patient DEMO-001 | 2026-11-06', font=font(23), fill=(60, 60, 60))
    if bilingual:
        draw.text((95, 190), 'تقرير معمل اصطناعي | Laboratory report', font=font(28), fill=(35, 45, 55))
    y = 300 if bilingual else 260
    for line in lines:
        draw.text((110, y), line, font=font(31), fill=(15, 15, 15))
        y += 105
    draw.text((95, size[1] - 90), 'Synthetic fixture — not a real patient record', font=font(19), fill=(80, 80, 80))
    return image


def make_scan(image: Image.Image, seed: int) -> Image.Image:
    random.seed(seed)
    rotated = image.rotate(-1.15, resample=Image.Resampling.BICUBIC, expand=False, fillcolor='white')
    pixels = rotated.load()
    for _ in range(18000):
        x = random.randrange(rotated.width)
        y = random.randrange(rotated.height)
        r, g, b = pixels[x, y]
        noise = random.choice((-18, -10, 8, 14))
        v = max(0, min(255, r + noise))
        pixels[x, y] = (v, v, v)
    return rotated.filter(ImageFilter.GaussianBlur(radius=0.18))


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    cbc = load_gt('synthetic-cbc-001-ground-truth.json')
    chemistry = load_gt('synthetic-chemistry-002-ground-truth.json')
    special = load_gt('synthetic-special-003-ground-truth.json')

    cbc_lines = [t['source_excerpt'] for t in cbc['tests'][:3]]
    nitrite_line = cbc['tests'][3]['source_excerpt']
    # The test label is present in the heading while the original excerpt remains a literal source line.
    cbc_pages = [cbc_lines, ['Urine nitrite', nitrite_line]]
    chemistry_lines = report_lines(chemistry)
    chemistry_lines.insert(2, 'Thyroid stimulating hormone')
    special_lines = report_lines(special)

    make_selectable_pdf(OUT / 'synthetic-cbc-selectable.pdf', 'Complete Blood Count', cbc_pages)
    make_selectable_pdf(OUT / 'synthetic-chemistry-selectable.pdf', 'Clinical Chemistry Panel', [chemistry_lines])
    make_selectable_pdf(OUT / 'synthetic-bilingual-selectable.pdf', 'Lipid and Urine Analysis', [special_lines], bilingual=True)

    cbc_image = draw_report(cbc_lines, 'Complete Blood Count')
    scan_image = make_scan(cbc_image, 37)
    scan_image.save(OUT / 'synthetic-cbc-scan.png', optimize=True)
    # A scanned-style PDF is intentionally raster-only (no selectable text).
    scanned_pdf = canvas.Canvas(str(OUT / 'synthetic-cbc-scanned.pdf'), pagesize=A4)
    scanned_pdf.drawImage(str(OUT / 'synthetic-cbc-scan.png'), 30, 190, width=535, height=368, preserveAspectRatio=True, mask='auto')
    scanned_pdf.showPage()
    second_page = make_scan(draw_report(['Urine nitrite', nitrite_line], 'Urine Analysis'), 41)
    second_page_path = OUT / '.synthetic-cbc-scan-page2.png'
    second_page.save(second_page_path)
    scanned_pdf.drawImage(str(second_page_path), 30, 190, width=535, height=368, preserveAspectRatio=True, mask='auto')
    scanned_pdf.save()
    second_page_path.unlink(missing_ok=True)

    chemistry_image = draw_report(chemistry_lines, 'Clinical Chemistry Panel', bilingual=True)
    chemistry_image.save(OUT / 'synthetic-bilingual-chemistry.png', optimize=True)
    qualitative_image = draw_report(special_lines, 'Qualitative and Lipid Results')
    qualitative_image.save(OUT / 'synthetic-qualitative-report.jpg', quality=92, optimize=True)

    image_cbc_gt = json.loads(json.dumps(cbc))
    image_cbc_gt['tests'] = image_cbc_gt['tests'][:3]
    for item in image_cbc_gt['tests']:
        item['source_page'] = 1
    (OUT / 'synthetic-cbc-image-ground-truth.json').write_text(json.dumps(image_cbc_gt, indent=2) + '\n', encoding='utf-8')

    manifest = {
        'provenance': 'Synthetic templates populated from scripts/ocr-fixtures/*-ground-truth.json',
        'files': [
            {'file': 'synthetic-cbc-selectable.pdf', 'ground_truth': 'synthetic-cbc-001-ground-truth.json', 'mode': 'selectable_pdf'},
            {'file': 'synthetic-chemistry-selectable.pdf', 'ground_truth': 'synthetic-chemistry-002-ground-truth.json', 'mode': 'selectable_pdf'},
            {'file': 'synthetic-bilingual-selectable.pdf', 'ground_truth': 'synthetic-special-003-ground-truth.json', 'mode': 'selectable_pdf_bilingual'},
            {'file': 'synthetic-cbc-scanned.pdf', 'ground_truth': 'synthetic-cbc-001-ground-truth.json', 'mode': 'scanned_pdf'},
            {'file': 'synthetic-cbc-scan.png', 'ground_truth': 'synthetic-cbc-image-ground-truth.json', 'mode': 'scanned_image'},
            {'file': 'synthetic-bilingual-chemistry.png', 'ground_truth': 'synthetic-chemistry-002-ground-truth.json', 'mode': 'bilingual_image'},
            {'file': 'synthetic-qualitative-report.jpg', 'ground_truth': 'synthetic-special-003-ground-truth.json', 'mode': 'qualitative_image'},
        ],
    }
    (OUT / 'synthetic_fixture_manifest.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
    print('Generated 4 PDFs (3 selectable-text, 1 raster-scanned) and 3 images (2 PNG, 1 JPG).')
    for entry in manifest['files']:
        path = OUT / entry['file']
        print(f"  {entry['file']}: {path.stat().st_size} bytes [{entry['mode']}]")


if __name__ == '__main__':
    main()
