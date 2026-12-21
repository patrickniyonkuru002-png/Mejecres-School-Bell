# backend/app/routes/auth.py
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.security import ADMIN_USERNAME, ADMIN_PASSWORD, make_admin_token

router = APIRouter(prefix="/api/auth", tags=["auth"])


class LoginBody(BaseModel):
    username: str
    password: str


@router.post("/login")
def login(body: LoginBody):
    if body.username.strip().lower() != ADMIN_USERNAME.lower() or body.password != ADMIN_PASSWORD:
        raise HTTPException(status_code=401, detail="Invalid credentials")
    return {
        "token": make_admin_token(ADMIN_USERNAME),
        "username": ADMIN_USERNAME,
    }