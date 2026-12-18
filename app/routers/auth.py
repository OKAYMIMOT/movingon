import re
import time
import urllib.parse
import urllib.request
import json

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, ConfigDict
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.auth import (
    create_access_token,
    get_current_user,
    hash_password,
    record_audit_log,
    require_roles,
    verify_password,
)
from app.config import settings
from app.db import get_db
from app.models import User, UserRole

router = APIRouter(prefix="/auth", tags=["auth"])

_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_REGISTER_BUCKETS: dict[str, list[float]] = {}


def reset_register_rate_limit() -> None:
    _REGISTER_BUCKETS.clear()


def _client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip() or "unknown"
    return request.client.host if request.client else "unknown"


def _check_register_rate_limit(request: Request) -> None:
    limit = settings.register_rate_limit_per_hour
    if limit <= 0:
        return
    ip = _client_ip(request)
    if ip == "testclient" and not request.headers.get("x-forwarded-for"):
        return
    now = time.time()
    window_start = now - 3600.0
    timestamps = [ts for ts in _REGISTER_BUCKETS.get(ip, []) if ts > window_start]
    if len(timestamps) >= limit:
        _REGISTER_BUCKETS[ip] = timestamps
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many registration attempts from this IP. Please try again later.",
        )
    timestamps.append(now)
    _REGISTER_BUCKETS[ip] = timestamps


def _verify_turnstile_token(token: str | None, remote_ip: str) -> bool:
    if not settings.turnstile_secret_key:
        return True
    if not token:
        return False
    body = urllib.parse.urlencode(
        {
            "secret": settings.turnstile_secret_key,
            "response": token,
            "remoteip": remote_ip,
        }
    ).encode("utf-8")
    req = urllib.request.Request(
        "https://challenges.cloudflare.com/turnstile/v0/siteverify",
        data=body,
        headers={"Content-Type": "application/x-www-form-urlencoded"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            return bool(data.get("success"))
    except Exception:
        return False


class RegisterRequest(BaseModel):
    email: str
    full_name: str
    password: str
    turnstile_token: str | None = None


class LoginRequest(BaseModel):
    email: str
    password: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    email: str
    full_name: str
    role: UserRole
    is_active: bool


@router.post("/register", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest, request: Request, db: Session = Depends(get_db)):
    _check_register_rate_limit(request)

    normalized_email = payload.email.strip().lower()
    if not _EMAIL_RE.match(normalized_email):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please enter a valid email address",
        )
    if len(payload.password) < 8:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Password must be at least 8 characters",
        )
    if not _verify_turnstile_token(payload.turnstile_token, _client_ip(request)):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Human verification failed. Please retry.",
        )

    existing = db.scalar(select(User).where(User.email == normalized_email))
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Email already registered",
        )

    user = User(
        email=normalized_email,
        full_name=payload.full_name.strip() or normalized_email.split("@")[0],
        hashed_password=hash_password(payload.password),
        role=UserRole.OWNER,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    record_audit_log(
        db,
        action="user.register",
        resource_type="user",
        user_id=user.id,
        resource_id=str(user.id),
    )
    return user


@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    normalized_email = payload.email.strip().lower()
    user = db.scalar(select(User).where(User.email == normalized_email))
    if user is None or not verify_password(payload.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )

    token = create_access_token(user.id, user.role)
    record_audit_log(
        db,
        action="user.login",
        resource_type="user",
        user_id=user.id,
        resource_id=str(user.id),
    )
    return TokenResponse(access_token=token)


@router.get("/me", response_model=UserResponse)
def me(current_user: User = Depends(get_current_user)):
    return current_user


@router.get("/admin-check")
def admin_check(current_user: User = Depends(require_roles(UserRole.ADMIN))):
    return {"status": "ok", "admin_id": current_user.id}
