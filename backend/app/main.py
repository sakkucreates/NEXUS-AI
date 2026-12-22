
from contextlib import asynccontextmanager
import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes.auth import router as auth_router
from app.api.routes.chat import router as chat_router
from app.api.routes.projects import router as project_router
from app.api.routes.settings import router as settings_router
from app.database import models  # noqa: F401
from app.database.connection import Base, engine


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    yield


# Create FastAPI application
app = FastAPI(
    title="NEXUS AI",
    description="Intelligent AI Workspace Backend",
    version="1.0.0",
    lifespan=lifespan,
)

# CORS Configuration
extra_origins = [
    origin.strip().rstrip("/")
    for origin in os.getenv("CORS_ORIGINS", "").split(",")
    if origin.strip()
]
allowed_origins = ["http://localhost:5173", "http://127.0.0.1:5173", *extra_origins]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_origin_regex=r"^https://.*\.vercel\.app$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Root API
@app.get("/")
async def root():
    return {
        "message": "Welcome to NEXUS AI",
        "status": "Backend is running"
    }


# Health Check API
@app.get("/health")
async def health_check():
    return {
        "status": "healthy",
        "service": "NEXUS AI Backend"
    }

# Register API Routers
app.include_router(auth_router)
app.include_router(chat_router)
app.include_router(project_router)
app.include_router(settings_router)