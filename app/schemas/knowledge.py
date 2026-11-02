
from pydantic import BaseModel, Field
from typing import List


class KnowledgeSearchRequest(BaseModel):
    query: str = Field(..., min_length=2)
    audience: str = "general"
    top_k: int = Field(default=5, ge=1, le=20)


class KnowledgeResult(BaseModel):
    content: str
    source: str
    category: str
    subcategory: str


class KnowledgeSearchResponse(BaseModel):
    query: str
    audience: str
    results: List[KnowledgeResult]
    total_results: int