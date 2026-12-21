# backend/app/main.py
import os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.database import Base, engine

# ── IMPORTANT: import models BEFORE create_all() so the tables are registered ──
import app.models  # noqa: F401

# Now create all tables (safe on every boot — only creates missing ones)
Base.metadata.create_all(bind=engine)

from app.routes.hardware import router as hardware_router
from app.routes.auth import router as auth_router
from app.routes.schedules import router as schedules_router
from app.services.scheduler import start_scheduler

app = FastAPI(
    title="Mejecres School Bell API",
    description="Smart automatic and remote school bell system",
    version="3.0.0",
)

ALLOWED_ORIGINS = [o.strip() for o in os.getenv(
    "ALLOWED_ORIGINS",
    "http://localhost:5173,http://127.0.0.1:5173,https://mejecres-school-bell.vercel.app"
).split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router)
app.include_router(hardware_router)
app.include_router(schedules_router)

_scheduler = start_scheduler()


@app.on_event("shutdown")
def _shutdown():
    try:
        _scheduler.shutdown(wait=False)
    except Exception:
        pass


@app.get("/")
def home():
    return {"message": "Welcome to Mejecres School Bell API", "status": "running"}


@app.get("/api/health")
def health():
    return {"status": "healthy", "service": "Mejecres School Bell"}