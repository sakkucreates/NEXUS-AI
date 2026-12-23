
from contextlib import asynccontextmanager
import logging
import os

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import inspect

from app.api.routes.auth import router as auth_router
from app.api.routes.chat import router as chat_router
from app.api.routes.projects import router as project_router
from app.api.routes.settings import router as settings_router
from app.database import models  # noqa: F401
from app.database.connection import Base, engine


@asynccontextmanager
async def lifespan(_app: FastAPI):
    if not inspect(engine).has_table("users"):
        Base.metadata.create_all(bind=engine)
    yield


# Create FastAPI application
app = FastAPI(
    title="NEXUS AI",
    description="Intelligent AI Workspace Backend",
    version="1.0.0",
    lifespan=lifespan,
)

extra_origins = [
    origin.strip().rstrip("/")
    for origin in os.getenv("CORS_ORIGINS", "").split(",")
    if origin.strip()
]
allowed_origins = ["http://localhost:5173", "http://127.0.0.1:5173", *extra_origins]


class UnhandledErrorMiddleware:
    """Catch unexpected errors inside CORSMiddleware so 500s keep CORS headers."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        response_started = False

        async def tracked_send(message):
            nonlocal response_started
            if message["type"] == "http.response.start":
                response_started = True
            await send(message)

        try:
            await self.app(scope, receive, tracked_send)
        except Exception:
            logging.exception("Unhandled server exception")
            if not response_started:
                response = JSONResponse(
                    {"detail": "Unexpected server error. Please try again."},
                    status_code=500,
                )
                await response(scope, receive, send)


# Added before CORSMiddleware so CORSMiddleware wraps error responses too
app.add_middleware(UnhandledErrorMiddleware)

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