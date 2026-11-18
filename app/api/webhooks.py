"""POST /webhook/<path> routes: the contract's n8n webhooks, now served by Python.

Also builds POST /api/<service> for S1-S6. All routes need the X-MedAssist-Key header.
"""
# NOTE: no `from __future__ import annotations` here - FastAPI must see the real model
# class in the closure below, not a string.
from fastapi import APIRouter, Body, Depends
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse

from app.api.registry import ENDPOINTS, SERVICES, Endpoint
from app.security import require_api_key

webhook_router = APIRouter(prefix="/webhook", dependencies=[Depends(require_api_key)])
service_router = APIRouter(prefix="/api", dependencies=[Depends(require_api_key)])


def _make_route(ep: Endpoint):
    model = ep.model

    async def route(payload: model = Body(...)):  # type: ignore[valid-type]
        result = await run_in_threadpool(ep.handler, payload.model_dump())
        return JSONResponse(status_code=ep.status, content=result)

    route.__name__ = f"{ep.key}_{ep.webhook_path.replace('-', '_')}"
    return route


for _ep in ENDPOINTS:
    webhook_router.add_api_route(f"/{_ep.webhook_path}", _make_route(_ep), methods=["POST"],
                                 status_code=_ep.status, summary=_ep.summary, tags=[f"Webhooks: {_ep.tag}"])

for _ep in SERVICES:
    service_router.add_api_route(f"/{_ep.webhook_path}", _make_route(_ep), methods=["POST"],
                                 status_code=_ep.status, summary=_ep.summary, tags=[_ep.tag])
