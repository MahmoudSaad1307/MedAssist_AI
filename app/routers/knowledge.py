from uuid import uuid4

from fastapi import APIRouter

from app.schemas.knowledge import (
    KnowledgeSearchRequest,
    KnowledgeSearchResponse
)

from app.services.knowledge_service import (
    search_knowledge
)


router = APIRouter(
    prefix="/api/knowledge",
    tags=["Cardiology Knowledge"]
)


@router.post(
    "/search",
    response_model=KnowledgeSearchResponse
)
def search_knowledge_endpoint(
    request: KnowledgeSearchRequest
):

    request_id = str(uuid4())

    search_data = search_knowledge(
        query=request.query,
        audience=request.audience,
        top_k=request.top_k
    )

    return KnowledgeSearchResponse(
        request_id=request_id,
        status="success",
        data=search_data,
        error=None
    )