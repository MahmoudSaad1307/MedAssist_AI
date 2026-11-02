from fastapi import FastAPI

from app.routers import knowledge


app = FastAPI(
    title="MedAssist AI - Cardiology Knowledge API",
    description="Cardiology Knowledge and RAG Services",
    version="1.0.0"
)


app.include_router(knowledge.router)


@app.get("/")
def home():
    return {
        "message": "MedAssist AI Knowledge API is running"
    }


@app.get("/health")
def health_check():
    return {
        "status": "healthy"
    }