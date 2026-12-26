import secrets, time, asyncio, threading
from contextlib import asynccontextmanager
from collections import defaultdict, deque
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from uuid import UUID
from zoneinfo import ZoneInfo
from fastapi import FastAPI, Depends, HTTPException, Request, Response, Query
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, FileResponse
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware
from sqlalchemy import select, func, delete
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.orm import Session as DB
from .config import get_settings
from .db import db_session
from .models import *
from .security import *
from .services import *
from . import schemas as S
from .locking import acquire


@asynccontextmanager
async def lifespan(_app):
    get_settings().validate_runtime()
    lock = acquire()
    try:
        yield
    finally:
        lock.close()


app = FastAPI(
    title=get_settings().brand["displayName"] + " API",
    version="1.0.0",
    lifespan=lifespan,
)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=list(get_settings().hosts))
limits = defaultdict(deque)
mutation_lock = threading.Lock()


def local_today():
    return datetime.now(ZoneInfo("Europe/Moscow")).date()


def err(status, code, message, **extra):
    raise HTTPException(status, detail={"code": code, "message": message, **extra})


def rate(request, key, n=10, seconds=60):
    q = limits[(request.client.host if request.client else "local", key)]
    t = time.monotonic()
    while q and q[0] < t - seconds:
        q.popleft()
    if len(q) >= n:
        err(429, "rate_limited", "Слишком много попыток")
    q.append(t)


def owned(db, cls, id, u):
    row = db.get(cls, id)
    if not row or getattr(row, "household_id", None) != u.household_id:
        err(404, "not_found", "Не найдено")
    return row


def preset_owned(db, id, u):
    return owned(db, Preset, id, u)


def event_owned(db, id, u):
    return owned(db, Event, id, u)


def event_json(db, e):
    d = obj(e)
    d["reactions"] = [
        obj(r) for r in db.scalars(select(Reaction).where(Reaction.event_id == e.id))
    ]
    return d


def task_json(db, t):
    d = obj(t)
    p = db.get(Preset, t.preset_id)
    d["preset"] = {
        "id": p.id,
        "title": p.title,
        "unit": p.unit,
        "kind": p.kind,
        "mode": p.mode,
    }
    completion = db.get(Event, t.completion_event_id) if t.completion_event_id else None
    d["completion"] = event_json(db, completion) if completion and not completion.deleted_at else None
    return d


def validate_alloc(db, u, alloc):
    d = {str(int(x["user_id"])): int(x["share_bps"]) for x in alloc}
    if sum(d.values()) != 10000 or any(v < 0 or v > 10000 for v in d.values()):
        err(422, "invalid_allocations", "Доли должны составлять 100%")
    ids = set(db.scalars(select(User.id).where(User.household_id == u.household_id)))
    if {int(k) for k in d} - ids:
        err(422, "invalid_allocations", "Участник не принадлежит семье")
    return d


def member_choice(db, u, value, shared=(None, "both")):
    if value in shared:
        return value
    person = db.get(User, int(value))
    if person is None or person.household_id != u.household_id:
        err(422, "invalid_member", "Участник не принадлежит вашему пространству")
    return value


def create_preset_row(db, u, b, is_saved=True):
    cat = owned(db, Category, int(b["category_id"]), u)
    raw = b.get("default_allocations", "recorder")
    alloc = "recorder" if raw in (None, "recorder") else validate_alloc(db, u, raw)
    mode = b.get("mode", "base")
    p = Preset(
        household_id=u.household_id,
        category_id=cat.id,
        title=str(b["title"])[:120],
        unit=str(b["unit"])[:120],
        description=str(b.get("description", ""))[:1000],
        kind=cat.kind,
        mode=mode,
        is_saved=is_saved,
        amount_minor=b.get("amount_minor"),
        beneficiary=member_choice(db, u, b.get("beneficiary")),
        default_allocations=alloc,
        created_by=u.id,
    )
    db.add(p)
    db.flush()
    db.add(
        PresetDefinition(
            preset_id=p.id,
            revision=1,
            title=p.title,
            unit=p.unit,
            description=p.description,
            kind=p.kind,
            mode=p.mode,
        )
    )
    _schedule(db, p, b.get("schedule"), local_today())
    audit(db, u, "preset", p.id, "create", after=obj(p))
    return p


def set_cookie(response, db, u):
    token, s = create_session(db, u)
    cookie(response, token)
    return s


@app.middleware("http")
async def security_headers(request, call_next):
    if request.method not in ("GET", "HEAD", "OPTIONS") and request.url.path.startswith(
        "/api/"
    ):
        try:
            check_origin(request)
        except HTTPException as e:
            return JSONResponse(
                e.detail,
                status_code=e.status_code,
                headers={"Cache-Control": "no-store"},
            )
    if request.method not in ("GET", "HEAD", "OPTIONS"):
        await asyncio.to_thread(mutation_lock.acquire)
        try:
            r = await call_next(request)
        finally:
            mutation_lock.release()
    else:
        r = await call_next(request)
    if request.url.path.startswith("/api/"):
        r.headers["Cache-Control"] = "no-store"
        r.headers["X-Content-Type-Options"] = "nosniff"
    return r


@app.exception_handler(HTTPException)
async def http_error(req, e):
    d = (
        e.detail
        if isinstance(e.detail, dict)
        else {"code": "http_error", "message": str(e.detail)}
    )
    return JSONResponse(d, status_code=e.status_code)


@app.exception_handler(RequestValidationError)
async def validation(req, e):
    fields = {".".join(map(str, x["loc"])): x["msg"] for x in e.errors()}
    return JSONResponse(
        {
            "code": "validation_error",
            "message": "Проверьте поля",
            "field_errors": fields,
        },
        422,
    )


@app.get("/api/health")
def health():
    return {"status": "ok", "demo": get_settings().demo_mode}


@app.get("/api/setup/status")
def setup_status(db: DB = Depends(db_session)):
    return {
        "setup_required": db.scalar(select(func.count(Household.id))) == 0,
        "brand": get_settings().brand,
        "demo": get_settings().demo_mode,
    }


@app.post("/api/setup", status_code=201)
def setup(
    b: S.Setup, request: Request, response: Response, db: DB = Depends(db_session)
):
    b = b.model_dump(mode="json", exclude_unset=True)
    rate(request, "setup", 5, 300)
    s = get_settings()
    if not s.bootstrap_token:
        err(503, "bootstrap_unconfigured", "BOOTSTRAP_TOKEN не настроен")
    if not secrets.compare_digest(str(b.get("bootstrap_token", "")), s.bootstrap_token):
        err(403, "bootstrap_invalid", "Неверный токен настройки")
    if len(str(b.get("password", ""))) not in range(12, 257):
        err(422, "password_length", "Пароль должен содержать 12–256 символов")
    try:
        if db.scalar(select(func.count(Household.id))):
            err(409, "already_setup", "Настройка уже выполнена")
        h = Household(name=str(b.get("household_name", ""))[:120])
        db.add(h)
        db.flush()
        u = User(
            household_id=h.id,
            slot=1,
            name=str(b.get("name", ""))[:120],
            login_normalized=str(b.get("login", "")).strip().casefold(),
            password_hash=passwords.hash(b["password"]),
        )
        db.add(u)
        db.flush()
        for n, k in (
            ("Быт", "chore"),
            ("Организация", "organization"),
            ("Финансы", "finance"),
        ):
            db.add(Category(household_id=h.id, name=n, kind=k))
        sess = set_cookie(response, db, u)
        db.commit()
        return {"user": obj(u), "household": obj(h), "csrf_token": sess.csrf_token}
    except (IntegrityError, OperationalError):
        db.rollback()
        err(409, "already_setup", "Настройка уже выполнена")


@app.post("/api/auth/login")
def login(
    b: S.Credentials, request: Request, response: Response, db: DB = Depends(db_session)
):
    b = b.model_dump(mode="json", exclude_unset=True)
    rate(request, "login", 10, 300)
    u = db.scalar(
        select(User).where(
            User.login_normalized == str(b.get("login", "")).strip().casefold()
        )
    )
    if not u or not passwords.verify(str(b.get("password", "")), u.password_hash):
        err(401, "credentials_invalid", "Неверный логин или пароль")
    sess = set_cookie(response, db, u)
    db.commit()
    return {"user": obj(u), "csrf_token": sess.csrf_token}


@app.get("/api/auth/me")
def me(request: Request, u=Depends(current), db: DB = Depends(db_session)):
    h = db.get(Household, u.household_id)
    p = db.scalar(
        select(User).where(User.household_id == u.household_id, User.id != u.id)
    )
    return {
        "user": obj(u),
        "household": obj(h),
        "partner": obj(p) if p else None,
        "csrf_token": request.state.session.csrf_token,
        "demo": get_settings().demo_mode,
    }


@app.post("/api/auth/logout", status_code=204)
def logout(
    request: Request, response: Response, u=Depends(csrf), db: DB = Depends(db_session)
):
    request.state.session.revoked_at = utcnow()
    db.commit()
    response.delete_cookie(get_settings().cookie_name, path="/")


@app.post("/api/auth/change-password")
def change_password(
    b: S.PasswordChange,
    request: Request,
    response: Response,
    u=Depends(csrf),
    db: DB = Depends(db_session),
):
    b = b.model_dump(mode="json", exclude_unset=True)
    if not passwords.verify(str(b.get("current_password", "")), u.password_hash):
        err(403, "password_invalid", "Текущий пароль неверен")
    if len(str(b.get("new_password", ""))) not in range(12, 257):
        err(422, "password_length", "Пароль должен содержать 12–256 символов")
    u.password_hash = passwords.hash(b["new_password"])
    nowt = utcnow()
    db.execute(select(Session).where(Session.user_id == u.id).with_for_update())
    for s in db.scalars(
        select(Session).where(Session.user_id == u.id, Session.revoked_at.is_(None))
    ):
        s.revoked_at = nowt
    sess = set_cookie(response, db, u)
    db.commit()
    return {"csrf_token": sess.csrf_token}


@app.get("/api/household")
def get_household(u=Depends(current), db: DB = Depends(db_session)):
    return obj(db.get(Household, u.household_id))


@app.patch("/api/users/me")
def patch_profile(b: S.ProfilePatch, u=Depends(csrf), db: DB = Depends(db_session)):
    b = b.model_dump(mode="json", exclude_unset=True)
    if u.version != b["expected_version"]:
        err(409, "version_conflict", "Профиль уже изменён", current_version=u.version)
    u.name = b["name"]
    u.version += 1
    db.commit()
    return obj(u)


@app.patch("/api/household")
def patch_household(b: S.HouseholdPatch, u=Depends(csrf), db: DB = Depends(db_session)):
    b = b.model_dump(mode="json", exclude_unset=True)
    h = db.get(Household, u.household_id)
    if h.version != b.get("expected_version"):
        err(409, "version_conflict", "Данные уже изменились", current_version=h.version)
    if "name" in b:
        h.name = str(b["name"])[:120]
    h.version += 1
    db.commit()
    return obj(h)


@app.post("/api/invitations", status_code=201)
def invite(u=Depends(csrf), db: DB = Depends(db_session)):
    if (
        db.scalar(
            select(func.count(User.id)).where(User.household_id == u.household_id)
        )
        >= 2
    ):
        err(409, "household_full", "В семье уже два участника")
    for old in db.scalars(
        select(Invitation).where(
            Invitation.household_id == u.household_id,
            Invitation.used_at.is_(None),
            Invitation.revoked_at.is_(None),
        )
    ):
        old.revoked_at = utcnow()
    token = secrets.token_urlsafe(48)
    i = Invitation(
        household_id=u.household_id,
        token_hash=token_hash(token),
        expires_at=utcnow() + timedelta(hours=48),
        created_by=u.id,
    )
    db.add(i)
    db.commit()
    return {
        "token": token,
        "join_path": "/join#token=" + token,
        "expires_at": i.expires_at,
    }


@app.post("/api/invitations/accept", status_code=201)
def accept_invite(
    b: S.Join, request: Request, response: Response, db: DB = Depends(db_session)
):
    b = b.model_dump(mode="json", exclude_unset=True)
    rate(request, "invite", 10, 300)
    if len(str(b.get("password", ""))) not in range(12, 257):
        err(422, "password_length", "Пароль должен содержать 12–256 символов")
    i = db.scalar(
        select(Invitation).where(
            Invitation.token_hash == token_hash(str(b.get("token", ""))),
            Invitation.used_at.is_(None),
            Invitation.revoked_at.is_(None),
            Invitation.expires_at > utcnow(),
        )
    )
    if not i:
        err(409, "invite_invalid", "Приглашение недействительно")
    try:
        if (
            db.scalar(
                select(func.count(User.id)).where(User.household_id == i.household_id)
            )
            >= 2
        ):
            err(409, "household_full", "В семье уже два участника")
        u = User(
            household_id=i.household_id,
            slot=2,
            name=str(b["name"])[:120],
            login_normalized=str(b["login"]).strip().casefold(),
            password_hash=passwords.hash(b["password"]),
        )
        db.add(u)
        db.flush()
        i.used_at = utcnow()
        sess = set_cookie(response, db, u)
        db.commit()
        return {
            "user": obj(u),
            "household": obj(db.get(Household, u.household_id)),
            "csrf_token": sess.csrf_token,
        }
    except IntegrityError:
        db.rollback()
        err(409, "invite_conflict", "Приглашение уже использовано или логин занят")


@app.get("/api/categories")
def categories(
    include_archived: bool = False,
    limit: int = Query(50, le=200),
    offset: int = 0,
    u=Depends(current),
    db: DB = Depends(db_session),
):
    q = select(Category).where(Category.household_id == u.household_id)
    if not include_archived:
        q = q.where(Category.archived_at.is_(None))
    total = db.scalar(select(func.count()).select_from(q.subquery()))
    return {
        "items": [
            obj(x)
            for x in db.scalars(q.order_by(Category.id).offset(offset).limit(limit))
        ],
        "total": total,
        "limit": limit,
        "offset": offset,
    }


@app.post("/api/categories", status_code=201)
def category_create(b: S.CategoryCreate, u=Depends(csrf), db: DB = Depends(db_session)):
    b = b.model_dump(mode="json", exclude_unset=True)
    if b.get("kind") not in ("chore", "organization", "finance"):
        err(422, "invalid_kind", "Неверный вид")
    x = Category(
        household_id=u.household_id, name=str(b.get("name", ""))[:120], kind=b["kind"]
    )
    db.add(x)
    db.commit()
    return obj(x)


@app.patch("/api/categories/{id}")
def category_patch(
    id: int, b: S.CategoryPatch, u=Depends(csrf), db: DB = Depends(db_session)
):
    b = b.model_dump(mode="json", exclude_unset=True)
    x = owned(db, Category, id, u)
    if x.version != b.get("expected_version"):
        err(409, "version_conflict", "Данные уже изменились", current_version=x.version)
    if "name" in b:
        x.name = str(b["name"])[:120]
    x.version += 1
    db.commit()
    return obj(x)


@app.post("/api/categories/{id}/{action}")
def category_archive(
    id: int, action: str, b: S.Versioned, u=Depends(csrf), db: DB = Depends(db_session)
):
    x = owned(db, Category, id, u)
    if action not in ("archive", "unarchive"):
        err(404, "not_found", "Не найдено")
    if x.version != b.expected_version:
        err(
            409, "version_conflict", "Категория уже изменена", current_version=x.version
        )
    x.archived_at = utcnow() if action == "archive" else None
    x.version += 1
    db.commit()
    return obj(x)


def preset_json(db, p, u):
    d = obj(p)
    d["ratings"] = {
        str(x.user_id): x.value
        for x in db.scalars(
            select(PresetRating).where(
                PresetRating.preset_id == p.id,
                PresetRating.revision == p.definition_revision,
            )
        )
    }
    f = db.scalar(
        select(Favorite).where(Favorite.preset_id == p.id, Favorite.user_id == u.id)
    )
    d["favorite"] = bool(f)
    d["favorite_position"] = f.position if f else None
    proposal = next(
        (
            x
            for x in db.scalars(
                select(WeightProposal).where(
                    WeightProposal.preset_id == p.id, WeightProposal.status == "pending"
                )
            )
        ),
        None,
    )
    d["pending_proposal"] = obj(proposal) if proposal else None
    if proposal:
        d["pending_proposal"]["proposer"] = {
            "id": proposal.proposer_id,
            "name": db.get(User, proposal.proposer_id).name,
        }
    d["my_rating"] = d["ratings"].get(str(u.id))
    partner = next(
        (
            x
            for x in db.scalars(
                select(User).where(User.household_id == u.household_id, User.id != u.id)
            )
        ),
        None,
    )
    d["partner_rating"] = d["ratings"].get(str(partner.id)) if partner else None
    d["agreed_weight"] = p.active_agreed_weight
    schedule = db.scalar(
        select(Schedule)
        .where(Schedule.preset_id == p.id, Schedule.effective_to.is_(None))
        .order_by(Schedule.effective_from.desc(), Schedule.id.desc())
    )
    d["schedule"] = (
        {
            "type": schedule.rule_type,
            "weekdays": schedule.weekdays,
            "month_day": schedule.month_day,
            "start_date": schedule.start_date.isoformat(),
            "effective_from": schedule.effective_from.isoformat(),
        }
        if schedule
        else None
    )
    return d


@app.get("/api/presets")
def presets(
    include_archived: bool = False,
    saved_only: bool = True,
    limit: int = Query(50, le=200),
    offset: int = 0,
    u=Depends(current),
    db: DB = Depends(db_session),
):
    q = select(Preset).where(Preset.household_id == u.household_id)
    if not include_archived:
        q = q.where(Preset.archived_at.is_(None))
    if saved_only:
        q = q.where(Preset.is_saved == True)
    total = db.scalar(select(func.count()).select_from(q.subquery()))
    return {
        "items": [
            preset_json(db, p, u)
            for p in db.scalars(q.order_by(Preset.id).offset(offset).limit(limit))
        ],
        "total": total,
        "limit": limit,
        "offset": offset,
    }


@app.post("/api/presets", status_code=201)
def preset_create(b: S.PresetCreate, u=Depends(csrf), db: DB = Depends(db_session)):
    b = b.model_dump(mode="json", exclude_unset=True)
    p = create_preset_row(db, u, b, b.get("is_saved", True))
    db.commit()
    return preset_json(db, p, u)


def _schedule(db, p, s, start):
    if not s:
        return
    typ = s.get("type", s.get("kind"))
    if typ not in ("weekdays", "monthly"):
        return
    db.add(
        Schedule(
            preset_id=p.id,
            rule_type=typ,
            weekdays=s.get("weekdays"),
            month_day=s.get("month_day", s.get("day")),
            start_date=date.fromisoformat(s.get("start_date", str(start))),
            effective_from=start,
        )
    )


@app.get("/api/presets/{id}")
def preset_get(id: int, u=Depends(current), db: DB = Depends(db_session)):
    return preset_json(db, preset_owned(db, id, u), u)


@app.get("/api/presets/{id}/history")
def preset_history(id: int, u=Depends(current), db: DB = Depends(db_session)):
    preset_owned(db, id, u)
    return {
        "definitions": [
            obj(x)
            for x in db.scalars(
                select(PresetDefinition)
                .where(PresetDefinition.preset_id == id)
                .order_by(PresetDefinition.revision)
            )
        ],
        "proposals": [
            obj(x)
            for x in db.scalars(
                select(WeightProposal)
                .where(WeightProposal.preset_id == id)
                .order_by(WeightProposal.id)
            )
        ],
        "audit": [
            obj(x)
            for x in db.scalars(
                select(Audit)
                .where(
                    Audit.household_id == u.household_id,
                    Audit.entity_type == "preset",
                    Audit.entity_id == id,
                )
                .order_by(Audit.id)
            )
        ],
    }


@app.post("/api/presets/{id}/save")
def preset_save(id: int, b: S.Versioned, u=Depends(csrf), db: DB = Depends(db_session)):
    b = b.model_dump(mode="json")
    p = preset_owned(db, id, u)
    if p.version != b["expected_version"]:
        err(409, "version_conflict", "Действие уже изменено", current_version=p.version)
    p.is_saved = True
    p.version += 1
    audit(db, u, "preset", p.id, "save_as_preset")
    db.commit()
    return preset_json(db, p, u)


@app.patch("/api/presets/{id}")
def preset_patch(
    id: int, b: S.PresetPatch, u=Depends(csrf), db: DB = Depends(db_session)
):
    b = b.model_dump(mode="json", exclude_unset=True)
    p = preset_owned(db, id, u)
    if p.version != b.get("expected_version"):
        err(409, "version_conflict", "Данные уже изменились", current_version=p.version)
    before = obj(p)
    semantic = any(
        k in b and b[k] != getattr(p, k)
        for k in ("unit", "description", "kind", "mode")
    ) or b.get("change_meaning")
    for k in ("title", "unit", "description", "amount_minor", "beneficiary"):
        if k in b:
            setattr(p, k, b[k])
    member_choice(db, u, p.beneficiary)
    if "category_id" in b:
        c = owned(db, Category, int(b["category_id"]), u)
        semantic = semantic or c.kind != p.kind
        p.category_id = c.id
        p.kind = c.kind
    if "mode" in b:
        p.mode = b["mode"]
    if "default_allocations" in b:
        p.default_allocations = (
            "recorder"
            if b["default_allocations"] in (None, "recorder")
            else validate_alloc(db, u, b["default_allocations"])
        )
    if semantic:
        p.definition_revision += 1
        p.active_agreed_weight = None
        p.agreement_version += 1
        db.execute(delete(PresetRating).where(PresetRating.preset_id == p.id))
        db.add(
            PresetDefinition(
                preset_id=p.id,
                revision=p.definition_revision,
                title=p.title,
                unit=p.unit,
                description=p.description,
                kind=p.kind,
                mode=p.mode,
            )
        )
    if "schedule" in b:
        today = local_today()
        revisions = list(db.scalars(select(Schedule).where(Schedule.preset_id == p.id)))
        current = next(
            (
                s
                for s in revisions
                if s.effective_from <= today
                and (s.effective_to is None or today < s.effective_to)
            ),
            None,
        )
        starts = today + timedelta(days=1) if current else today
        latest = next((s for s in reversed(revisions) if s.effective_to is None), None)
        desired = b["schedule"]
        unchanged = latest is None and desired is None
        if latest and desired:
            unchanged = (
                latest.rule_type == desired["type"]
                and (latest.weekdays or []) == (desired.get("weekdays") or [])
                and latest.month_day == desired.get("month_day")
                and latest.start_date.isoformat()
                == desired.get("start_date", latest.start_date.isoformat())
            )
        if not unchanged:
            for s in revisions:
                if s.effective_to is None or s.effective_from >= starts:
                    # Superseded future revisions remain in history with an empty validity interval.
                    s.effective_to = max(starts, s.effective_from)
            _schedule(db, p, desired, starts)
    p.version += 1
    audit(db, u, "preset", p.id, "update", before, obj(p))
    db.commit()
    return preset_json(db, p, u)


@app.post("/api/presets/{id}/archive")
@app.post("/api/presets/{id}/unarchive")
def preset_archive(
    id: int,
    request: Request,
    b: S.Versioned,
    u=Depends(csrf),
    db: DB = Depends(db_session),
):
    action = request.url.path.rsplit("/", 1)[-1]
    p = preset_owned(db, id, u)
    if p.version != b.expected_version:
        err(409, "version_conflict", "Пресет уже изменён", current_version=p.version)
    if action not in ("archive", "unarchive"):
        err(404, "not_found", "Не найдено")
    p.archived_at = utcnow() if action == "archive" else None
    p.version += 1
    db.commit()
    return preset_json(db, p, u)


@app.put("/api/presets/{id}/favorite")
def favorite(id: int, b: S.Favorite, u=Depends(csrf), db: DB = Depends(db_session)):
    b = b.model_dump(mode="json", exclude_unset=True)
    p = preset_owned(db, id, u)
    f = db.scalar(
        select(Favorite).where(Favorite.preset_id == id, Favorite.user_id == u.id)
    )
    if b.get("favorite", True):
        if not f:
            f = Favorite(preset_id=id, user_id=u.id)
            db.add(f)
        f.position = int(b.get("position", 0))
    elif f:
        db.delete(f)
    db.commit()
    return preset_json(db, p, u)


@app.put("/api/presets/{id}/rating/me")
def rating(id: int, b: S.Rating, u=Depends(csrf), db: DB = Depends(db_session)):
    b = b.model_dump(mode="json", exclude_unset=True)
    p = preset_owned(db, id, u)
    v = b.get("value")
    if p.version != b["expected_version"]:
        err(409, "version_conflict", "Пресет уже изменён", current_version=p.version)
    if not isinstance(v, int) or not 1 <= v <= 5:
        err(422, "invalid_rating", "Оценка должна быть от 1 до 5")
    r = db.scalar(
        select(PresetRating).where(
            PresetRating.preset_id == id, PresetRating.user_id == u.id
        )
    )
    if not r:
        r = PresetRating(
            preset_id=id, user_id=u.id, value=v, revision=p.definition_revision
        )
        db.add(r)
    r.value = v
    r.revision = p.definition_revision
    p.version += 1
    audit(db, u, "preset", id, "rating", after={"value": v})
    db.commit()
    return preset_json(db, p, u)


@app.delete("/api/presets/{id}/rating/me")
def rating_delete(
    id: int, b: S.Versioned, u=Depends(csrf), db: DB = Depends(db_session)
):
    p = preset_owned(db, id, u)
    if p.version != b.expected_version:
        err(409, "version_conflict", "Пресет уже изменён", current_version=p.version)
    db.execute(
        delete(PresetRating).where(
            PresetRating.preset_id == id, PresetRating.user_id == u.id
        )
    )
    p.version += 1
    audit(db, u, "preset", id, "rating_clear", after={"user_id": u.id})
    db.commit()
    return preset_json(db, p, u)


@app.post("/api/presets/{id}/ratings/me/backfill")
def ratings_backfill(
    id: int, b: S.PersonalBackfill, u=Depends(csrf), db: DB = Depends(db_session)
):
    b = b.model_dump(mode="json", exclude_unset=True)
    p = preset_owned(db, id, u)
    v = b.get("value")
    if p.version != b["expected_version"]:
        err(409, "version_conflict", "Пресет уже изменён", current_version=p.version)
    if not isinstance(v, int) or not 1 <= v <= 5:
        err(422, "invalid_rating", "Оценка должна быть от 1 до 5")
    target_revision = int(b.get("target_definition_revision") or p.definition_revision)
    if not db.scalar(
        select(PresetDefinition.id).where(
            PresetDefinition.preset_id == id,
            PresetDefinition.revision == target_revision,
        )
    ):
        err(409, "definition_changed", "Версия действия изменилась")
    ids = set(map(int, b.get("event_ids", [])))
    events = list(
        db.scalars(
            select(Event).where(
                Event.id.in_(ids),
                Event.preset_id == id,
                Event.household_id == u.household_id,
                Event.definition_revision == target_revision,
                Event.deleted_at.is_(None),
            )
        )
    )
    if len(events) != len(ids):
        err(409, "backfill_changed", "Список событий изменился")
    expected_versions = b.get("event_versions")
    if expected_versions is not None and (
        set(expected_versions) != {str(x) for x in ids}
        or any(expected_versions[str(e.id)] != e.version for e in events)
    ):
        err(409, "backfill_changed", "Выбранные события изменились")
    updated = 0
    for e in events:
        rs = dict(e.ratings_snapshot)
        if rs.get(str(u.id)) is None:
            rs[str(u.id)] = v
            e.ratings_snapshot = rs
            e.version += 1
            updated += 1
            audit(
                db,
                u,
                "event",
                e.id,
                "rating_backfill",
                after={
                    "user_id": u.id,
                    "value": v,
                    "definition_revision": target_revision,
                },
            )
    db.commit()
    return {"updated": updated, "definition_revision": target_revision}


@app.post("/api/presets/{id}/weight-proposals", status_code=201)
def proposal(id: int, b: S.Proposal, u=Depends(csrf), db: DB = Depends(db_session)):
    b = b.model_dump(mode="json", exclude_unset=True)
    p = preset_owned(db, id, u)
    v = b.get("value")
    scope = b.get("scope", "future_and_selected")
    rev = int(b.get("target_definition_revision", p.definition_revision))
    ids = list(map(int, b.get("backfill_event_ids", [])))
    if p.version != b["expected_version"]:
        err(409, "version_conflict", "Пресет уже изменён", current_version=p.version)
    if not isinstance(v, int) or not 1 <= v <= 5:
        err(422, "invalid_weight", "Вес должен быть от 1 до 5")
    if (
        scope not in ("future_and_selected", "backfill_only")
        or scope == "backfill_only"
        and not ids
    ):
        err(422, "invalid_scope", "Для исторического заполнения выберите события")
    if not db.scalar(
        select(PresetDefinition).where(
            PresetDefinition.preset_id == id, PresetDefinition.revision == rev
        )
    ):
        err(409, "definition_changed", "Версия действия изменилась")
    for old in db.scalars(
        select(WeightProposal).where(
            WeightProposal.preset_id == id, WeightProposal.status == "pending"
        )
    ):
        if old.proposer_id != u.id:
            err(409, "version_conflict", "У партнёра уже есть предложение. Обновите данные.")
        old.status = "cancelled"
        old.decided_at = utcnow()
    selected = (
        list(
            db.scalars(
                select(Event).where(
                    Event.id.in_(ids),
                    Event.preset_id == id,
                    Event.definition_revision == rev,
                    Event.household_id == u.household_id,
                    Event.deleted_at.is_(None),
                )
            )
        )
        if ids
        else []
    )
    if len(selected) != len(ids) or any(e.agreed_weight is not None for e in selected):
        err(409, "backfill_changed", "Выбранные события изменились")
    x = WeightProposal(
        preset_id=id,
        target_revision=rev,
        scope=scope,
        value=v,
        proposer_id=u.id,
        backfill_event_ids=ids,
        selected_event_versions={str(e.id): e.version for e in selected},
    )
    db.add(x)
    db.commit()
    return obj(x)


@app.get("/api/weight-proposals")
def proposal_list(
    status: str | None = None,
    limit: int = Query(50, le=200),
    offset: int = 0,
    u=Depends(current),
    db: DB = Depends(db_session),
):
    pids = select(Preset.id).where(Preset.household_id == u.household_id)
    q = select(WeightProposal).where(WeightProposal.preset_id.in_(pids))
    if status:
        q = q.where(WeightProposal.status == status)
    total = db.scalar(select(func.count()).select_from(q.subquery()))
    return {
        "items": [
            obj(x)
            for x in db.scalars(
                q.order_by(WeightProposal.id.desc()).offset(offset).limit(limit)
            )
        ],
        "total": total,
        "limit": limit,
        "offset": offset,
    }


@app.get("/api/weight-proposals/{id}")
def proposal_get(id: int, u=Depends(current), db: DB = Depends(db_session)):
    proposal = db.get(WeightProposal, id)
    if proposal is None:
        err(404, "not_found", "Предложение не найдено")
    preset_owned(db, proposal.preset_id, u)
    return obj(proposal)


@app.post("/api/weight-proposals/{id}/{action}")
def proposal_decide(
    id: int, action: str, b: S.Versioned, u=Depends(csrf), db: DB = Depends(db_session)
):
    b = b.model_dump()
    x = db.get(WeightProposal, id)
    p = db.get(Preset, x.preset_id) if x else None
    if not x or not p or p.household_id != u.household_id:
        err(404, "not_found", "Не найдено")
    if x.status != "pending" or x.version != b.get("expected_version"):
        err(
            409,
            "proposal_changed",
            "Предложение уже изменилось",
            current_version=x.version,
        )
    if action == "accept" and x.proposer_id == u.id:
        err(403, "self_accept_forbidden", "Автор не может принять своё предложение")
    if action not in ("accept", "reject", "cancel"):
        err(404, "not_found", "Не найдено")
    if action == "cancel" and x.proposer_id != u.id:
        err(403, "forbidden", "Отменить может автор")
    if action == "accept":
        if (
            x.scope == "future_and_selected"
            and x.target_revision != p.definition_revision
        ):
            err(409, "definition_changed", "Версия действия изменилась")
        events = (
            list(
                db.scalars(
                    select(Event).where(
                        Event.id.in_(x.backfill_event_ids),
                        Event.preset_id == p.id,
                        Event.definition_revision == x.target_revision,
                        Event.deleted_at.is_(None),
                    )
                )
            )
            if x.backfill_event_ids
            else []
        )
        if len(events) != len(x.backfill_event_ids) or any(
            e.agreed_weight is not None
            or x.selected_event_versions.get(str(e.id)) != e.version
            for e in events
        ):
            err(409, "backfill_changed", "Выбранные события изменились")
        for e in events:
            e.agreed_weight = x.value
            e.agreement_version += 1
            e.version += 1
            audit(db, u, "event", e.id, "weight_backfill", after={"value": x.value})
        if (
            x.scope == "future_and_selected"
            and x.target_revision == p.definition_revision
        ):
            p.active_agreed_weight = x.value
            p.agreement_version += 1
            p.version += 1
        x.status = "accepted"
    else:
        x.status = "rejected" if action == "reject" else "cancelled"
    x.decided_at = utcnow()
    x.decided_by = u.id
    x.version += 1
    db.commit()
    return obj(x)


def _check_occurrence_completion(
    occurrence: Occurrence | None, expected_version: int | None = None
):
    version = occurrence.version if occurrence else 1
    if expected_version is not None and version != expected_version:
        err(409, "version_conflict", "Повтор уже изменён", current_version=version)
    if occurrence and occurrence.status == "skipped":
        err(409, "occurrence_skipped", "Сначала верните пропущенный повтор")


def create_event(db, u, b, p=None, task=None, occurrence=None):
    p = p or preset_owned(db, int(b["preset_id"]), u)
    key = str(b.get("idempotency_key", ""))
    try:
        UUID(key)
    except ValueError:
        err(422, "invalid_idempotency_key", "Нужен UUID")
    h = body_hash(b)
    old = db.scalar(
        select(Idempotency).where(
            Idempotency.household_id == u.household_id,
            Idempotency.user_id == u.id,
            Idempotency.key == key,
        )
    )
    if old:
        if old.request_hash != h:
            err(409, "idempotency_conflict", "Ключ уже использован с другими данными")
        return db.get(Event, old.event_id), False
    if (
        b.get("expected_preset_version") is not None
        and p.version != b["expected_preset_version"]
    ):
        err(409, "version_conflict", "Пресет изменился", current_version=p.version)
    d = date.fromisoformat(b.get("occurred_on") or str(local_today()))
    if d > local_today():
        err(422, "future_event", "Будущее выполнение недопустимо")
    alloc = (
        (
            {str(u.id): 10000}
            if p.default_allocations == "recorder"
            else p.default_allocations
        )
        if b.get("use_defaults")
        else validate_alloc(
            db,
            u,
            b["allocations"]
            if b.get("allocations") is not None
            else [{"user_id": u.id, "share_bps": 10000}],
        )
    )
    ratings = {
        str(x.user_id): x.value
        for x in db.scalars(
            select(PresetRating).where(
                PresetRating.preset_id == p.id,
                PresetRating.revision == p.definition_revision,
            )
        )
    }
    cat = db.get(Category, p.category_id)
    e = Event(
        household_id=u.household_id,
        preset_id=p.id,
        definition_revision=p.definition_revision,
        recorded_by=u.id,
        occurred_on=d,
        title_snapshot=p.title,
        unit_snapshot=p.unit,
        description_snapshot=p.description,
        category_name_snapshot=cat.name,
        category_id_snapshot=cat.id,
        kind_snapshot=p.kind,
        mode_snapshot=p.mode,
        agreed_weight=p.active_agreed_weight,
        agreement_version=p.agreement_version,
        ratings_snapshot=ratings,
        allocations=alloc,
        amount_minor=b.get("amount_minor", p.amount_minor),
        beneficiary=member_choice(db, u, b.get("beneficiary", p.beneficiary)),
        comment=str(b.get("comment", ""))[:2000],
        task_id=task.id if task else None,
        occurrence_date=occurrence.due_date if occurrence else None,
    )
    db.add(e)
    db.flush()
    db.add(
        Idempotency(
            household_id=u.household_id,
            user_id=u.id,
            key=key,
            request_hash=h,
            event_id=e.id,
        )
    )
    audit(db, u, "event", e.id, "create", after=obj(e))
    if task:
        task.status = "done"
        task.completion_event_id = e.id
        task.version += 1
    if occurrence:
        occurrence.status = "done"
        occurrence.completion_event_id = e.id
        occurrence.version += 1
    return e, True


@app.get("/api/events")
def events(
    limit: int = Query(50, le=200),
    offset: int = 0,
    include_cancelled: bool = False,
    from_: date | None = Query(None, alias="from"),
    to: date | None = None,
    category_id: int | None = None,
    preset_id: int | None = None,
    mode: str | None = None,
    user_id: int | None = None,
    search: str | None = None,
    u=Depends(current),
    db: DB = Depends(db_session),
):
    q = select(Event).where(Event.household_id == u.household_id)
    if not include_cancelled:
        q = q.where(Event.deleted_at.is_(None))
    if from_:
        q = q.where(Event.occurred_on >= from_)
    if to:
        q = q.where(Event.occurred_on < to)
    if category_id:
        q = q.where(Event.category_id_snapshot == category_id)
    if preset_id:
        q = q.where(Event.preset_id == preset_id)
    if mode:
        q = q.where(Event.mode_snapshot == mode)
    if search:
        pattern = f"%{search[:200]}%"
        q = q.where(
            or_(Event.title_snapshot.ilike(pattern), Event.comment.ilike(pattern))
        )
    if user_id:
        if not db.scalar(
            select(User.id).where(
                User.id == user_id, User.household_id == u.household_id
            )
        ):
            err(404, "not_found", "Участник не найден")
        q = q.where(func.json_extract(Event.allocations, f'$."{user_id}"') > 0)
    total = db.scalar(select(func.count()).select_from(q.subquery()))
    rows = db.scalars(
        q.order_by(Event.occurred_on.desc(), Event.id.desc())
        .offset(offset)
        .limit(limit)
    )
    return {
        "items": [event_json(db, e) for e in rows],
        "total": total,
        "limit": limit,
        "offset": offset,
    }


@app.post("/api/events", status_code=201)
def event_create(b: S.EventCreate, u=Depends(csrf), db: DB = Depends(db_session)):
    b = b.model_dump(mode="json", exclude_unset=True)
    key = str(b.get("idempotency_key", ""))
    old = db.scalar(
        select(Idempotency).where(
            Idempotency.household_id == u.household_id,
            Idempotency.user_id == u.id,
            Idempotency.key == key,
        )
    )
    if old:
        if old.request_hash != body_hash(b):
            err(409, "idempotency_conflict", "Ключ уже использован с другими данными")
        return event_json(db, db.get(Event, old.event_id))
    p = (
        preset_owned(db, int(b["preset_id"]), u)
        if b.get("preset_id")
        else create_preset_row(db, u, b["preset"], False)
    )
    occ = None
    task = None
    if b.get("intent") == "quick" and b.get("task_id"):
        err(422, "invalid_link", "Быстрое выполнение нельзя связать с разовой задачей")
    if b.get("task_id"):
        task = owned(db, Task, int(b["task_id"]), u)
        if task.preset_id != p.id:
            err(409, "task_preset_mismatch", "Дело относится к другому действию")
        if task.status == "done":
            err(
                409,
                "task_done",
                "Дело уже выполнено",
                event_id=task.completion_event_id,
            )
    if b.get("occurrence_date"):
        od = date.fromisoformat(b["occurrence_date"])
        if not any(
            due(s, od)
            for s in db.scalars(select(Schedule).where(Schedule.preset_id == p.id))
        ):
            err(409, "no_occurrence", "На эту дату нет повтора")
        occ = db.scalar(
            select(Occurrence).where(
                Occurrence.preset_id == p.id, Occurrence.due_date == od
            )
        )
        if occ and occ.status == "done":
            err(
                409,
                "occurrence_done",
                "Повтор уже выполнен",
                event_id=occ.completion_event_id,
            )
        _check_occurrence_completion(occ)
        if not occ:
            occ = Occurrence(preset_id=p.id, due_date=od, status="open")
            db.add(occ)
            db.flush()
    if b.get("intent", "standalone") == "quick":
        today = local_today()
        s = next(
            (
                s
                for s in db.scalars(select(Schedule).where(Schedule.preset_id == p.id))
                if due(s, today)
            ),
            None,
        )
        if s:
            occ = db.scalar(
                select(Occurrence).where(
                    Occurrence.preset_id == p.id, Occurrence.due_date == today
                )
            )
            if occ and occ.status == "done":
                err(
                    409,
                    "occurrence_done",
                    "Сегодня уже отмечено",
                    event_id=occ.completion_event_id,
                )
            _check_occurrence_completion(occ)
            if not occ:
                occ = Occurrence(preset_id=p.id, due_date=today, status="open")
                db.add(occ)
                db.flush()
    try:
        e, _ = create_event(db, u, b, p, task=task, occurrence=occ)
        db.commit()
    except IntegrityError:
        db.rollback()
        err(409, "completion_conflict", "Уже отмечено")
    return event_json(db, e)


@app.get("/api/events/{id}")
def event_get(id: int, u=Depends(current), db: DB = Depends(db_session)):
    return event_json(db, event_owned(db, id, u))


@app.patch("/api/events/{id}")
def event_patch(
    id: int, b: S.EventPatch, u=Depends(csrf), db: DB = Depends(db_session)
):
    b = b.model_dump(mode="json", exclude_unset=True)
    e = event_owned(db, id, u)
    if e.recorded_by != u.id:
        err(403, "author_only", "Изменить может автор")
    if e.version != b.get("expected_version"):
        err(409, "version_conflict", "Запись уже изменена", current_version=e.version)
    before = obj(e)
    for k in ("amount_minor", "beneficiary", "comment"):
        if k in b:
            setattr(e, k, b[k])
    member_choice(db, u, e.beneficiary)
    if "occurred_on" in b:
        d = date.fromisoformat(b["occurred_on"])
        if d > local_today():
            err(422, "future_event", "Будущее выполнение недопустимо")
        e.occurred_on = d
    if "allocations" in b:
        e.allocations = validate_alloc(db, u, b["allocations"])
    e.version += 1
    audit(db, u, "event", e.id, "update", before, obj(e))
    db.commit()
    return obj(e)


@app.post("/api/events/{id}/cancel")
def event_cancel(
    id: int, b: S.Versioned, u=Depends(csrf), db: DB = Depends(db_session)
):
    b = b.model_dump(mode="json", exclude_unset=True)
    e = event_owned(db, id, u)
    if e.recorded_by != u.id:
        err(403, "author_only", "Отменить может автор")
    if e.deleted_at:
        return obj(e)
    if e.version != b["expected_version"]:
        err(409, "version_conflict", "Запись уже изменена", current_version=e.version)
    e.deleted_at = utcnow()
    e.deleted_by = u.id
    e.version += 1
    if e.task_id:
        t = db.get(Task, e.task_id)
        if t and t.completion_event_id == e.id:
            t.status = "open"
            t.completion_event_id = None
            t.version += 1
    if e.occurrence_date:
        o = db.scalar(
            select(Occurrence).where(
                Occurrence.preset_id == e.preset_id,
                Occurrence.due_date == e.occurrence_date,
            )
        )
        if o and o.completion_event_id == e.id:
            o.status = "open"
            o.completion_event_id = None
            o.version += 1
    audit(db, u, "event", e.id, "cancel")
    db.commit()
    return obj(e)


@app.put("/api/events/{id}/rating/me")
def event_rating(id: int, b: S.Rating, u=Depends(csrf), db: DB = Depends(db_session)):
    b = b.model_dump(mode="json", exclude_unset=True)
    e = event_owned(db, id, u)
    v = b.get("value")
    if e.version != b["expected_version"]:
        err(409, "version_conflict", "Запись уже изменена", current_version=e.version)
    if not isinstance(v, int) or not 1 <= v <= 5:
        err(422, "invalid_rating", "Оценка должна быть от 1 до 5")
    rs = dict(e.ratings_snapshot)
    before = rs.get(str(u.id))
    rs[str(u.id)] = v
    e.ratings_snapshot = rs
    e.version += 1
    audit(db, u, "event", id, "rating", {"value": before}, {"value": v})
    db.commit()
    return obj(e)


def reaction_activity(db, u):
    return db.execute(
        select(Reaction, Event, User)
        .join(Event, Reaction.event_id == Event.id)
        .join(User, Reaction.user_id == User.id)
        .where(Event.household_id == u.household_id, Event.deleted_at.is_(None))
        .order_by(Reaction.updated_at.desc(), Reaction.id.desc())
    ).all()


def incoming_reaction(r, e, u):
    return r.user_id != u.id and e.allocations.get(str(u.id), 0) > 0


@app.get("/api/activity/reactions")
def activity_reactions(limit: int = Query(20, ge=1, le=100), offset: int = Query(0, ge=0), u=Depends(current), db: DB = Depends(db_session)):
    # Capture before reading: a reaction arriving during this request stays unread.
    through = now()
    rows = reaction_activity(db, u)
    def unread(r, e):
        return incoming_reaction(r, e, u) and (u.reactions_seen_at is None or r.updated_at > u.reactions_seen_at)
    return {
        "items": [{"id": r.id, "kind": r.kind, "sender": {"id": sender.id, "name": sender.name},
                   "event": event_json(db, e), "created_at": r.updated_at.isoformat() + "Z",
                   "incoming": incoming_reaction(r, e, u), "unread": unread(r, e)}
                  for r, e, sender in rows[offset:offset + limit]],
        "unread": sum(unread(r, e) for r, e, _ in rows),
        "total": len(rows), "limit": limit, "offset": offset, "through": through.isoformat(),
    }


@app.post("/api/activity/reactions/seen", status_code=204)
def activity_seen(b: S.ActivitySeen, u=Depends(csrf), db: DB = Depends(db_session)):
    through = b.through
    if through.tzinfo is None:
        err(422, "invalid_timestamp", "Нужна дата с часовым поясом")
    through = through.astimezone(timezone.utc).replace(tzinfo=None)
    through = min(through, now().replace(tzinfo=None))
    if u.reactions_seen_at is None or through > u.reactions_seen_at:
        u.reactions_seen_at = through
    db.commit()


@app.get("/api/activity/progress")
def activity_progress(u=Depends(current), db: DB = Depends(db_session)):
    from .activity import progress
    events = list(db.scalars(select(Event).where(Event.household_id == u.household_id, Event.deleted_at.is_(None))))
    received = sum(incoming_reaction(r, e, u) for r, e, _ in reaction_activity(db, u))
    return progress(events, u.id, local_today(), received)


@app.put("/api/events/{id}/reaction/me")
def reaction(id: int, b: S.Reaction, u=Depends(csrf), db: DB = Depends(db_session)):
    b = b.model_dump(mode="json", exclude_unset=True)
    e = event_owned(db, id, u)
    if e.deleted_at:
        err(409, "event_cancelled", "Нельзя благодарить за отменённое действие")
    k = b.get("kind", b.get("value"))
    if k not in ("pleasant", "helped", "special"):
        err(422, "invalid_reaction", "Неверная реакция")
    r = db.scalar(
        select(Reaction).where(Reaction.event_id == id, Reaction.user_id == u.id)
    )
    if not r:
        r = Reaction(event_id=id, user_id=u.id, kind=k)
        db.add(r)
    elif r.kind != k:
        r.kind = k
        r.updated_at = now()
    db.commit()
    return obj(r)


@app.delete("/api/events/{id}/reaction/me", status_code=204)
def reaction_delete(id: int, u=Depends(csrf), db: DB = Depends(db_session)):
    event_owned(db, id, u)
    db.execute(
        delete(Reaction).where(Reaction.event_id == id, Reaction.user_id == u.id)
    )
    db.commit()


@app.get("/api/events/{id}/history")
def history(id: int, u=Depends(current), db: DB = Depends(db_session)):
    event_owned(db, id, u)
    return {
        "items": [
            obj(a)
            for a in db.scalars(
                select(Audit)
                .where(
                    Audit.household_id == u.household_id,
                    Audit.entity_type == "event",
                    Audit.entity_id == id,
                )
                .order_by(Audit.id)
            )
        ]
    }


@app.get("/api/tasks")
def tasks(
    limit: int = Query(50, le=200),
    offset: int = 0,
    u=Depends(current),
    db: DB = Depends(db_session),
):
    q = select(Task).where(Task.household_id == u.household_id)
    total = db.scalar(select(func.count()).select_from(q.subquery()))
    return {
        "items": [
            task_json(db, x)
            for x in db.scalars(q.order_by(Task.id.desc()).offset(offset).limit(limit))
        ],
        "total": total,
        "limit": limit,
        "offset": offset,
    }


@app.post("/api/tasks", status_code=201)
def task_create(b: S.TaskCreate, u=Depends(csrf), db: DB = Depends(db_session)):
    b = b.model_dump(mode="json", exclude_unset=True)
    p = (
        preset_owned(db, int(b["preset_id"]), u)
        if b.get("preset_id")
        else create_preset_row(db, u, b["preset"], False)
    )
    t = Task(
        household_id=u.household_id,
        preset_id=p.id,
        due_date=date.fromisoformat(b["due_date"]) if b.get("due_date") else None,
        assignee=str(member_choice(db, u, b.get("assignee", "any"), ("any",))),
        note=str(b.get("note", ""))[:1000],
        created_by=u.id,
    )
    db.add(t)
    db.commit()
    return task_json(db, t)


@app.patch("/api/tasks/{id}")
def task_patch(id: int, b: S.TaskPatch, u=Depends(csrf), db: DB = Depends(db_session)):
    b = b.model_dump(mode="json", exclude_unset=True)
    t = owned(db, Task, id, u)
    if t.status == "done":
        err(409, "task_done", "Исправляйте завершившую запись")
    if t.version != b.get("expected_version"):
        err(409, "version_conflict", "Задача уже изменена", current_version=t.version)
    for k in ("assignee", "note"):
        if k in b:
            setattr(t, k, b[k])
    member_choice(db, u, t.assignee, ("any",))
    if "due_date" in b:
        t.due_date = date.fromisoformat(b["due_date"]) if b["due_date"] else None
    t.version += 1
    db.commit()
    return obj(t)


@app.post("/api/tasks/{id}/complete")
def task_complete(
    id: int, b: S.Completion, u=Depends(csrf), db: DB = Depends(db_session)
):
    b = b.model_dump(mode="json", exclude_unset=True)
    t = owned(db, Task, id, u)
    if t.status == "done":
        return obj(db.get(Event, t.completion_event_id))
    if b.get("expected_version") is not None and t.version != b["expected_version"]:
        err(409, "version_conflict", "Задача уже изменена", current_version=t.version)
    b = {**b, "preset_id": t.preset_id}
    try:
        e, _ = create_event(db, u, b, task=t)
        db.commit()
    except IntegrityError:
        db.rollback()
        current = db.get(Task, id)
        err(
            409,
            "completion_conflict",
            "Задача уже выполнена",
            event_id=current.completion_event_id if current else None,
        )
    return obj(e)


@app.post("/api/tasks/{id}/{action}")
def task_status(
    id: int,
    action: str,
    b: S.StatusChange,
    u=Depends(csrf),
    db: DB = Depends(db_session),
):
    b = b.model_dump(mode="json", exclude_unset=True)
    t = owned(db, Task, id, u)
    if t.version != b["expected_version"]:
        err(409, "version_conflict", "Задача уже изменена", current_version=t.version)
    if t.status == "done":
        err(409, "task_done", "Сначала отмените связанное выполнение")
    if action == "skip":
        t.status = "skipped"
        t.skipped_reason = b.get("reason")
    elif action == "reopen" and t.status == "skipped":
        t.status = "open"
        t.skipped_reason = None
    else:
        err(409, "invalid_transition", "Недопустимый переход")
    t.version += 1
    db.commit()
    return obj(t)


@app.get("/api/agenda")
def agenda(
    from_: date = Query(alias="from"),
    to: date = Query(),
    u=Depends(current),
    db: DB = Depends(db_session),
):
    items = []
    presets = list(
        db.scalars(
            select(Preset).where(
                Preset.household_id == u.household_id, Preset.archived_at.is_(None)
            )
        )
    )
    for p in presets:
        schedules = list(db.scalars(select(Schedule).where(Schedule.preset_id == p.id)))
        if not schedules:
            continue
        # Today requests a full month. Load the shared details once per preset,
        # but preserve the individual status and version of each scheduled day.
        occurrences = {
            row.due_date: row
            for row in db.scalars(
                select(Occurrence).where(
                    Occurrence.preset_id == p.id,
                    Occurrence.due_date >= from_,
                    Occurrence.due_date < to,
                )
            )
        }
        details = None
        d = from_
        while d < to:
            if any(due(s, d) for s in schedules):
                if details is None:
                    details = preset_json(db, p, u)
                o = occurrences.get(d)
                items.append(
                    {
                        "preset": details,
                        "due_date": d.isoformat(),
                        "status": o.status if o else "open",
                        "completion_event_id": o.completion_event_id if o else None,
                        "completion": event_json(db, db.get(Event, o.completion_event_id)) if o and o.completion_event_id else None,
                        "version": o.version if o else 1,
                    }
                )
            d += timedelta(days=1)
    return {"items": items}


@app.post("/api/agenda/{preset_id}/{due_date}/complete")
def agenda_complete(
    preset_id: int,
    due_date: date,
    b: S.Completion,
    u=Depends(csrf),
    db: DB = Depends(db_session),
):
    b = b.model_dump(mode="json", exclude_unset=True)
    p = preset_owned(db, preset_id, u)
    if not any(
        due(s, due_date)
        for s in db.scalars(select(Schedule).where(Schedule.preset_id == p.id))
    ):
        err(409, "no_occurrence", "На эту дату нет повтора")
    o = db.scalar(
        select(Occurrence).where(
            Occurrence.preset_id == p.id, Occurrence.due_date == due_date
        )
    )
    if o and o.status == "done":
        return obj(db.get(Event, o.completion_event_id))
    _check_occurrence_completion(o, b.get("expected_version"))
    if not o:
        o = Occurrence(preset_id=p.id, due_date=due_date, status="open")
        db.add(o)
        db.flush()
    try:
        e, _ = create_event(
            db,
            u,
            {**b, "preset_id": p.id, "occurred_on": str(due_date)},
            p,
            occurrence=o,
        )
        db.commit()
    except IntegrityError:
        db.rollback()
        err(409, "completion_conflict", "Повтор уже выполнен")
    return obj(e)


@app.post("/api/agenda/{preset_id}/{due_date}/{action}")
def agenda_status(
    preset_id: int,
    due_date: date,
    action: str,
    b: S.StatusChange,
    u=Depends(csrf),
    db: DB = Depends(db_session),
):
    b = b.model_dump(mode="json", exclude_unset=True)
    p = preset_owned(db, preset_id, u)
    o = db.scalar(
        select(Occurrence).where(
            Occurrence.preset_id == p.id, Occurrence.due_date == due_date
        )
    )
    if not any(
        due(s, due_date)
        for s in db.scalars(select(Schedule).where(Schedule.preset_id == p.id))
    ):
        err(409, "no_occurrence", "На эту дату нет повтора")
    if o and o.status == "done":
        err(409, "occurrence_done", "Сначала отмените связанное выполнение")
    if not o:
        o = Occurrence(preset_id=p.id, due_date=due_date, status="open", version=1)
        db.add(o)
        db.flush()
    if o.version != b["expected_version"]:
        err(409, "version_conflict", "Повтор уже изменён", current_version=o.version)
    if action == "skip":
        o.status = "skipped"
    elif action == "reopen" and o.status == "skipped":
        o.status = "open"
    else:
        err(409, "invalid_transition", "Недопустимый переход")
    o.version += 1
    db.commit()
    return obj(o)


@app.get("/api/shopping")
def shopping(
    limit: int = Query(50, le=200),
    offset: int = 0,
    u=Depends(current),
    db: DB = Depends(db_session),
):
    q = select(ShoppingItem).where(ShoppingItem.household_id == u.household_id)
    total = db.scalar(select(func.count()).select_from(q.subquery()))
    return {
        "items": [
            obj(x)
            for x in db.scalars(
                q.order_by(
                    ShoppingItem.purchased_at.is_not(None),
                    ShoppingItem.position,
                    ShoppingItem.id,
                )
                .offset(offset)
                .limit(limit)
            )
        ],
        "total": total,
        "limit": limit,
        "offset": offset,
    }


@app.post("/api/shopping", status_code=201)
def shopping_create(b: S.ShoppingCreate, u=Depends(csrf), db: DB = Depends(db_session)):
    b = b.model_dump(mode="json", exclude_unset=True)
    x = ShoppingItem(
        household_id=u.household_id,
        title=str(b["title"])[:200],
        quantity=str(b.get("quantity", ""))[:50],
        note=str(b.get("note", ""))[:500],
        created_by=u.id,
        position=int(b.get("position", 0)),
    )
    db.add(x)
    db.commit()
    return obj(x)


@app.patch("/api/shopping/{id}")
def shopping_patch(
    id: int, b: S.ShoppingPatch, u=Depends(csrf), db: DB = Depends(db_session)
):
    b = b.model_dump(mode="json", exclude_unset=True)
    x = owned(db, ShoppingItem, id, u)
    if x.version != b.get("expected_version"):
        err(409, "version_conflict", "Пункт уже изменён", current_version=x.version)
    for k in ("title", "quantity", "note", "position"):
        if k in b:
            setattr(x, k, b[k])
    x.version += 1
    db.commit()
    return obj(x)


@app.post("/api/shopping/{id}/{action}")
def shopping_status(
    id: int, action: str, b: S.Versioned, u=Depends(csrf), db: DB = Depends(db_session)
):
    b = b.model_dump(mode="json", exclude_unset=True)
    x = owned(db, ShoppingItem, id, u)
    if x.version != b["expected_version"]:
        err(409, "version_conflict", "Пункт уже изменён", current_version=x.version)
    if action == "purchase":
        x.purchased_at = utcnow()
        x.purchased_by = u.id
    elif action == "reopen":
        x.purchased_at = None
        x.purchased_by = None
    else:
        err(404, "not_found", "Не найдено")
    x.version += 1
    db.commit()
    return obj(x)


@app.delete("/api/shopping/{id}", status_code=204)
def shopping_delete(
    id: int, b: S.Versioned, u=Depends(csrf), db: DB = Depends(db_session)
):
    item = owned(db, ShoppingItem, id, u)
    if item.version != b.expected_version:
        err(409, "version_conflict", "Пункт уже изменён", current_version=item.version)
    db.delete(item)
    db.commit()


@app.post("/api/shopping/clear-purchased")
def shopping_clear(u=Depends(csrf), db: DB = Depends(db_session)):
    n = db.execute(
        delete(ShoppingItem).where(
            ShoppingItem.household_id == u.household_id,
            ShoppingItem.purchased_at.is_not(None),
        )
    ).rowcount
    db.commit()
    return {"deleted": n}


@app.get("/api/reports/contribution")
def contribution(
    from_: date = Query(alias="from"),
    to: date = Query(),
    view: str = "agreed",
    viewer_id: int | None = None,
    category_id: int | None = None,
    u=Depends(current),
    db: DB = Depends(db_session),
):
    if view not in ("agreed", "personal"):
        err(422, "invalid_view", "Неверное представление")
    if view == "personal":
        viewer_id = viewer_id or u.id
    try:
        return report(db, u.household_id, from_, to, view, viewer_id, category_id)
    except ValueError:
        err(404, "viewer_not_found", "Участник не найден")


@app.get("/api/reports/extras")
def extras(
    from_: date = Query(alias="from"),
    to: date = Query(),
    u=Depends(current),
    db: DB = Depends(db_session),
):
    ev = list(
        db.scalars(
            select(Event).where(
                Event.household_id == u.household_id,
                Event.occurred_on >= from_,
                Event.occurred_on < to,
                Event.mode_snapshot == "extra",
                Event.deleted_at.is_(None),
            )
        )
    )
    units = {}
    for e in ev:
        if e.agreed_weight:
            for uid, s in e.allocations.items():
                units[uid] = units.get(uid, 0) + e.agreed_weight * s
    finance = [e for e in ev if e.kind_snapshot == "finance"]
    with_amount = [e for e in finance if e.amount_minor is not None]
    return {
        "count": len(ev),
        "unrated": sum(e.agreed_weight is None for e in ev),
        "score_units": units,
        "items": [obj(e) for e in ev],
        "amount_minor": sum(e.amount_minor for e in with_amount),
        "finance": {
            "amount_minor": sum(e.amount_minor for e in with_amount),
            "with_amount": len(with_amount),
            "total": len(finance),
        },
    }


@app.get("/api/export/json")
def export(u=Depends(current), db: DB = Depends(db_session)):
    presets = list(
        db.scalars(select(Preset).where(Preset.household_id == u.household_id))
    )
    pids = [p.id for p in presets]
    events = list(db.scalars(select(Event).where(Event.household_id == u.household_id)))
    eids = [e.id for e in events]
    rows = lambda cls, q: [obj(x) for x in db.scalars(select(cls).where(q))]
    return {
        "format_version": 1,
        "exported_at": utcnow().isoformat(),
        "household": obj(db.get(Household, u.household_id)),
        "users": rows(User, User.household_id == u.household_id),
        "categories": rows(Category, Category.household_id == u.household_id),
        "presets": [obj(x) for x in presets],
        "preset_definitions": rows(
            PresetDefinition, PresetDefinition.preset_id.in_(pids)
        ),
        "preset_ratings": rows(PresetRating, PresetRating.preset_id.in_(pids)),
        "favorites": rows(Favorite, Favorite.preset_id.in_(pids)),
        "weight_proposals": rows(WeightProposal, WeightProposal.preset_id.in_(pids)),
        "schedules": rows(Schedule, Schedule.preset_id.in_(pids)),
        "events": [obj(x) for x in events],
        "reactions": rows(Reaction, Reaction.event_id.in_(eids)),
        "tasks": rows(Task, Task.household_id == u.household_id),
        "occurrences": rows(Occurrence, Occurrence.preset_id.in_(pids)),
        "shopping": rows(ShoppingItem, ShoppingItem.household_id == u.household_id),
        "audit": rows(Audit, Audit.household_id == u.household_id),
    }


static_raw = __import__("os").environ.get("STATIC_DIR")
static = Path(static_raw) if static_raw else None
if static and (static / "index.html").exists() and (static / "assets").exists():
    app.mount("/assets", StaticFiles(directory=static / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        if path == "api" or path.startswith("api/"):
            return JSONResponse({"code": "not_found", "message": "Не найдено"}, 404)
        root = static.resolve()
        candidate = (root / path).resolve()
        if candidate.is_relative_to(root) and candidate.is_file():
            return FileResponse(candidate)
        if "." in Path(path).name:
            return JSONResponse({"code": "not_found", "message": "Не найдено"}, 404)
        return FileResponse(static / "index.html")
