from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict
from typing import List
from clients.ollama_client import generate_embeddings_vectors
from core.deps import roles
from core.ratelimit import limiter

router = APIRouter(prefix="/api", tags=["Embeddings (S3)"])


class EmbedRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    texts: List[str]


@router.post("/embed")
@limiter.limit("30/minute")
async def create_embeddings(request: Request, req: EmbedRequest, _user: dict = Depends(roles("doctor", "admin"))):
    return await generate_embeddings_vectors(req.texts)
