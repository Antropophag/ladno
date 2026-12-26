import hashlib, secrets, time
from datetime import datetime, timedelta, timezone
from fastapi import Depends, HTTPException, Request
from pwdlib import PasswordHash
from sqlalchemy import select
from sqlalchemy.orm import Session as DB
from .config import get_settings
from .db import db_session
from .models import Session, User

passwords = PasswordHash.recommended()


def token_hash(s):
    return hashlib.sha256(s.encode()).hexdigest()


def utcnow():
    return datetime.now(timezone.utc)


def create_session(db, user):
    token = secrets.token_urlsafe(48)
    row = Session(
        user_id=user.id,
        token_hash=token_hash(token),
        csrf_token=secrets.token_urlsafe(32),
        expires_at=utcnow() + timedelta(days=get_settings().session_ttl_days),
    )
    db.add(row)
    db.flush()
    return token, row


def current(request: Request, db: DB = Depends(db_session)):
    token = request.cookies.get(get_settings().cookie_name)
    if not token:
        raise HTTPException(
            401, detail={"code": "unauthorized", "message": "Требуется вход"}
        )
    s = db.scalar(
        select(Session).where(
            Session.token_hash == token_hash(token),
            Session.revoked_at.is_(None),
            Session.expires_at > utcnow(),
        )
    )
    if not s:
        raise HTTPException(
            401, detail={"code": "session_expired", "message": "Сессия истекла"}
        )
    u = db.get(User, s.user_id)
    request.state.session = s
    return u


def csrf(request: Request, u=Depends(current)):
    if request.headers.get("x-csrf-token") != request.state.session.csrf_token:
        raise HTTPException(
            403, detail={"code": "csrf_invalid", "message": "Неверный CSRF-токен"}
        )
    return u


def check_origin(request: Request):
    origin = request.headers.get("origin")
    if origin not in get_settings().origins:
        raise HTTPException(
            403, detail={"code": "origin_invalid", "message": "Недопустимый Origin"}
        )
    if (
        request.method not in ("GET", "HEAD")
        and request.headers.get("content-type", "").split(";")[0] != "application/json"
    ):
        raise HTTPException(
            415, detail={"code": "json_required", "message": "Требуется JSON"}
        )


def cookie(response, token):
    s = get_settings()
    response.set_cookie(
        s.cookie_name,
        token,
        httponly=True,
        secure=s.app_env == "production",
        samesite="lax",
        path="/",
        max_age=s.session_ttl_days * 86400,
    )
