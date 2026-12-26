import calendar, hashlib, json
from datetime import date, timedelta
from sqlalchemy import select
from .models import *


def obj(x):
    d = {c.name: getattr(x, c.name) for c in x.__table__.columns}
    if isinstance(x, WeightProposal):
        d["target_definition_revision"] = x.target_revision
    for secret in ("password_hash", "token_hash", "csrf_token"):
        d.pop(secret, None)
    for k, v in list(d.items()):
        if isinstance(v, datetime):
            d[k] = (
                v.replace(tzinfo=timezone.utc)
                if v.tzinfo is None
                else v.astimezone(timezone.utc)
            ).isoformat()
        elif isinstance(v, date):
            d[k] = v.isoformat()
    return d


def audit(db, u, typ, eid, action, before=None, after=None):
    db.add(
        Audit(
            household_id=u.household_id,
            actor_id=u.id,
            entity_type=typ,
            entity_id=eid,
            action=action,
            before=before,
            after=after,
        )
    )


def require_version(row, expected):
    if expected is None or row.version != expected:
        raise ValueError("version_conflict")


def body_hash(b):
    return hashlib.sha256(
        json.dumps(b, sort_keys=True, separators=(",", ":"), default=str).encode()
    ).hexdigest()


def due(schedule, d):
    if (
        d < schedule.start_date
        or d < schedule.effective_from
        or schedule.effective_to
        and d >= schedule.effective_to
    ):
        return False
    if schedule.rule_type == "weekdays":
        return d.weekday() in schedule.weekdays
    if schedule.rule_type == "monthly":
        return d.day == min(schedule.month_day, calendar.monthrange(d.year, d.month)[1])
    return False


def report(db, hid, start, end, view="agreed", viewer_id=None, category_id=None):
    q = select(Event).where(
        Event.household_id == hid,
        Event.occurred_on >= start,
        Event.occurred_on < end,
        Event.deleted_at.is_(None),
        Event.mode_snapshot == "base",
    )
    events = list(db.scalars(q))
    users = list(
        db.scalars(select(User).where(User.household_id == hid).order_by(User.slot))
    )
    if view == "personal" and viewer_id not in {u.id for u in users}:
        raise ValueError("invalid_viewer")
    if category_id:
        cat = db.get(Category, category_id)
        if cat and cat.household_id == hid:
            events = [e for e in events if e.category_id_snapshot == cat.id]
        else:
            events = []
    eligible = []
    if view == "agreed":
        eligible = [e for e in events if e.agreed_weight is not None]
    elif len(users) == 2:
        eligible = [
            e
            for e in events
            if all(
                str(u.id) in e.ratings_snapshot
                and e.ratings_snapshot[str(u.id)] is not None
                for u in users
            )
        ]
    units = {u.id: 0 for u in users}
    for e in eligible:
        weight = (
            e.agreed_weight
            if view == "agreed"
            else e.ratings_snapshot.get(str(viewer_id))
        )
        for uid, share in e.allocations.items():
            units[int(uid)] = units.get(int(uid), 0) + weight * int(share)
    total = sum(units.values())
    first = round(100 * units[users[0].id] / total, 1) if total else None
    members = []
    for i, u in enumerate(users):
        pct = (first if i == 0 else round(100 - first, 1)) if total else None
        members.append(
            {
                "user_id": u.id,
                "name": u.name,
                "score_units": units[u.id],
                "points": units[u.id] / 10000,
                "pct": pct,
            }
        )
    all_finance = [e for e in events if e.kind_snapshot == "finance"]
    finance = [e for e in all_finance if e.amount_minor is not None]
    return {
        "view": view,
        "from": start.isoformat(),
        "to": end.isoformat(),
        "members": members,
        "coverage": {"included": len(eligible), "total": len(events)},
        "excluded": [e.id for e in events if e not in eligible],
        "finance": {
            "amount_minor": sum(e.amount_minor for e in finance),
            "count": len(finance),
            "with_amount": len(finance),
            "total": len(all_finance),
        },
    }
