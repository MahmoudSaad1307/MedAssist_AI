"""Page-facing REST routes (contract Appendix, "Page calls" column).

In the original design the gateway translated these into POST webhooks for n8n. Here they
call the same Python handlers directly, so the web page can talk to this app as-is.
Query parameters use the contract's field names.
"""
from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Body, Depends
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse

from app import schemas as s
from app.api.registry import BY_KEY
from app.security import require_api_key

router = APIRouter(prefix="/api", dependencies=[Depends(require_api_key)])


async def _call(key: str, body: dict) -> JSONResponse:
    ep = BY_KEY[key]
    result = await run_in_threadpool(ep.handler, body)
    return JSONResponse(status_code=ep.status, content=result)


# ------------------------------------------------------------------ Nourhan
@router.post("/knowledge/search", tags=["Page API: knowledge"], summary="N1", status_code=200)
async def n1(payload: s.KnowledgeSearchIn = Body(...)):
    return await _call("N1", payload.model_dump())


@router.post("/knowledge/answer", tags=["Page API: knowledge"], summary="ADDITION grounded answer", status_code=200)
async def x1(payload: s.KnowledgeSearchIn = Body(...)):
    return await _call("X1", payload.model_dump())


@router.post("/knowledge/documents", tags=["Page API: knowledge"], summary="N2", status_code=202)
async def n2(payload: s.DocumentCreateIn = Body(...)):
    return await _call("N2", payload.model_dump())


@router.get("/knowledge/documents", tags=["Page API: knowledge"], summary="N3", status_code=200)
async def n3(status: Optional[str] = None, topic: Optional[str] = None, limit: Optional[int] = None):
    return await _call("N3", {"status": status, "topic": topic, "limit": limit})


@router.get("/knowledge/documents/{document_id}", tags=["Page API: knowledge"], summary="N4", status_code=200)
async def n4(document_id: str):
    return await _call("N4", {"document_id": document_id})


@router.delete("/knowledge/documents/{document_id}", tags=["Page API: knowledge"], summary="N5", status_code=200)
async def n5(document_id: str):
    return await _call("N5", {"document_id": document_id})


@router.post("/knowledge/documents/{document_id}/reingest", tags=["Page API: knowledge"], summary="N6",
             status_code=202)
async def n6(document_id: str):
    return await _call("N6", {"document_id": document_id})


@router.get("/education", tags=["Page API: education"], summary="N7", status_code=200)
async def n7(audience: Optional[str] = None, topic: Optional[str] = None, language: Optional[str] = None):
    return await _call("N7", {"audience": audience, "topic": topic, "language": language})


# declared before /education/{content_id} so "pending" is not taken as an id
@router.get("/education/pending", tags=["Page API: education"], summary="N10", status_code=200)
async def n10(language: Optional[str] = None, limit: Optional[int] = None):
    return await _call("N10", {"language": language, "limit": limit})


@router.post("/education/generate", tags=["Page API: education"], summary="N9", status_code=201)
async def n9(payload: s.EducationGenerateIn = Body(...)):
    return await _call("N9", payload.model_dump())


@router.post("/education/{content_id}/media", tags=["Page API: education"], summary="ADDITION image + audio again",
             status_code=200)
async def x2(content_id: str):
    return await _call("X2", {"content_id": content_id})


@router.get("/education/{content_id}", tags=["Page API: education"], summary="N8", status_code=200)
async def n8(content_id: str, audience: Optional[str] = None):
    return await _call("N8", {"content_id": content_id, "audience": audience})


