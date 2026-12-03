from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from .db import pool
from .errors import ApiError
from .routes import approvals, audit, safety, timeline


@asynccontextmanager
async def lifespan(app: FastAPI):
    pool.open()
    yield
    pool.close()


app = FastAPI(title="MedAssist - Karim's services", lifespan=lifespan)


@app.exception_handler(ApiError)
async def api_error_handler(request: Request, exc: ApiError):
    body = {"error": exc.message, "code": exc.code}
    if exc.details:
        body["details"] = exc.details
    return JSONResponse(status_code=exc.status, content=body)


@app.exception_handler(Exception)
async def unexpected_error_handler(request: Request, exc: Exception):
    # Never leak internals or request data (privacy rule)
    return JSONResponse(
        status_code=500,
        content={"error": "Unexpected failure", "code": "INTERNAL_ERROR"},
    )


# Same /webhook/<path> shape the n8n workflows use, so the gateway needs no changes
app.include_router(audit.router, prefix="/webhook")
app.include_router(approvals.router, prefix="/webhook")
app.include_router(safety.router, prefix="/webhook")
app.include_router(timeline.router, prefix="/webhook")

@app.get("/health")
async def health() -> dict:
    return {"status": "ok"}