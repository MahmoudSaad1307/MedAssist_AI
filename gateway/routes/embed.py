from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict
from typing import List
from clients.ollama_client import generate_embeddings_vectors

router = APIRouter(prefix="/api", tags=["Embeddings (S3)"])


class EmbedRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    texts: List[str]


@router.post("/embed")
async def create_embeddings(req: EmbedRequest):
    return await generate_embeddings_vectors(req.texts)
