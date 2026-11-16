from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict
from typing import Optional
from clients.tts_engine import synthesize_speech

router = APIRouter(prefix="/api", tags=["TTS (S1)"])


class TTSRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: str
    language: str
    voice: Optional[str] = None
    speed: Optional[float] = 1.0


@router.post("/tts")
def text_to_speech(req: TTSRequest):
    return synthesize_speech(
        text=req.text,
        language=req.language,
        voice=req.voice,
        speed=req.speed,
    )
