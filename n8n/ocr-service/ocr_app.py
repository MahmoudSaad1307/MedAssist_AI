"""Local-only OCR sidecar for synthetic PNG/JPG and scanned PDF inputs."""
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.responses import JSONResponse
from PIL import Image
from pdf2image import convert_from_bytes
import io
import pytesseract

app = FastAPI(title="MedAssist local OCR", version="0.1.0")
ALLOWED = {"application/pdf", "image/png", "image/jpeg"}


def extract_image_text(image: Image.Image, language: str = "eng+ara") -> str:
    return pytesseract.image_to_string(image, lang=language)


def extract_document_text(data: bytes, content_type: str, language: str = "eng+ara") -> tuple[str, int]:
    if not data:
        raise ValueError("Empty upload")
    if content_type == "application/pdf":
        pages = convert_from_bytes(data)
        if not pages:
            raise ValueError("PDF has no pages")
        return "\n\f\n".join(extract_image_text(page, language) for page in pages), len(pages)
    if content_type not in {"image/png", "image/jpeg"}:
        raise ValueError("Unsupported content type")
    image = Image.open(io.BytesIO(data))
    if image.format not in {"PNG", "JPEG"}:
        raise ValueError("Unsupported image format")
    return extract_image_text(image, language), 1


@app.post("/ocr")
async def ocr(file: UploadFile = File(...)):
    if file.content_type not in ALLOWED:
        raise HTTPException(status_code=400, detail="Only PDF, PNG or JPG files are supported")
    try:
        text, page_count = extract_document_text(await file.read(), file.content_type)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid document upload") from None
    except Exception:
        # Do not expose file contents, OCR output, or health details in errors.
        raise HTTPException(status_code=503, detail="Local OCR service unavailable") from None
    return JSONResponse({"text": text, "page_count": page_count, "language": "eng+ara"})
