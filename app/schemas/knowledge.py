from typing import Optional, Literal
from pydantic import BaseModel, Field


# Incoming search request
class KnowledgeSearchRequest(BaseModel):
    query: str = Field(..., min_length=2)
    audience: str = "general"
    top_k: int = Field(default=5, ge=1, le=20)


# Individual search result
class KnowledgeResult(BaseModel):
    title: str
    content: str
    source: str
    category: str
    subcategory: str


# Search results data
class KnowledgeSearchData(BaseModel):
    query: str
    audience: str
    results: list[KnowledgeResult]
    total_results: int


# Standard error structure
class APIError(BaseModel):
    code: str
    message: str
    details: Optional[dict] = None


# Standard API response
class KnowledgeSearchResponse(BaseModel):
    request_id: str
    status: Literal["success", "error"]
    data: Optional[KnowledgeSearchData] = None
    error: Optional[APIError] = None