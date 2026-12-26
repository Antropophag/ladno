"""API invariants against a migrated, file-backed SQLite database and real sessions."""

from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import json
import secrets
from uuid import uuid4

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
import pytest
from sqlalchemy.orm import sessionmaker

from app.config import get_settings
from app.db import db_session, make_engine
from app.main import app, limits

ORIGIN = "http://127.0.0.1:5173"
PASSWORD = "real-test-password-12345"


@pytest.fixture
def clients(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_PATH", str(tmp_path / "test.sqlite3"))
    monkeypatch.setenv("BOOTSTRAP_TOKEN", "test-bootstrap-secret-12345")
    monkeypatch.setenv("PUBLIC_URL", ORIGIN)
    monkeypatch.setenv("APP_ENV", "test")
    get_settings.cache_clear()
    cfg = Config(str(Path(__file__).parents[1] / "alembic.ini"))
    cfg.set_main_option(
        "script_location", str(Path(__file__).parents[1] / "migrations")
    )
    command.upgrade(cfg, "head")
    engine = make_engine(str(tmp_path / "test.sqlite3"))
    factory = sessionmaker(engine, expire_on_commit=False)

    def connection():
        with factory() as db:
            yield db

    app.dependency_overrides[db_session] = connection
    limits.clear()
    created = []

    def client():
        c = TestClient(app, base_url=ORIGIN, headers={"Origin": ORIGIN})
        created.append(c)
        return c

    client.engine = engine
    yield client
    for c in created:
        c.close()
    app.dependency_overrides.clear()
    engine.dispose()
    get_settings.cache_clear()


def ok(response, statuses=(200, 201)):
    assert response.status_code in statuses, response.text
    return response.json() if response.content else None


def csrf(client):
    result = ok(client.get("/api/auth/me"))
    client.headers["X-CSRF-Token"] = result["csrf_token"]
    return result


def setup(client, login="alice"):
    result = ok(
        client.post(
            "/api/setup",
            json={
                "bootstrap_token": "test-bootstrap-secret-12345",
                "household_name": "Дом",
                "name": "Аня",
                "login": login,
                "password": PASSWORD,
            },
        )
    )
    csrf(client)
    return result


def pair(factory):
    a, b = factory(), factory()
    setup(a)
    invitation = ok(a.post("/api/invitations", json={}))
    ok(
        b.post(
            "/api/invitations/accept",
            json={
                "token": invitation["token"],
                "name": "Борис",
                "login": "boris",
                "password": PASSWORD,
            },
        )
    )
    ma, mb = csrf(a), csrf(b)
    return a, b, ma["user"]["id"], mb["user"]["id"]


def preset(a, **overrides):
    category = ok(a.get("/api/categories"))["items"][0]
    return ok(
        a.post(
            "/api/presets",
            json={
                "title": "Помыть посуду",
                "unit": "один цикл",
                "category_id": category["id"],
                "mode": "base",
                **overrides,
            },
        )
    )


def event(a, p, **overrides):
    return a.post(
        "/api/events",
        json={
            "preset_id": p["id"],
            "expected_preset_version": p["version"],
            "use_defaults": True,
            "intent": "standalone",
            "idempotency_key": str(uuid4()),
            **overrides,
        },
    )


def test_private_access_origin_csrf_and_secret_redaction(clients):
    a = clients()
    assert a.get("/api/events").status_code == 401
    assert (
        a.post(
            "/api/setup", json={}, headers={"Origin": "https://evil.example"}
        ).status_code
        == 403
    )
    result = setup(a)
    assert "password_hash" not in json.dumps(result)
    me = ok(a.get("/api/auth/me"))
    assert "password_hash" not in json.dumps(me)
    assert a.get("/api/auth/me").headers["cache-control"] == "no-store"
    assert (
        a.post(
            "/api/invitations", json={}, headers={"X-CSRF-Token": "wrong"}
        ).status_code
        == 403
    )
    assert (
        a.post(
            "/api/invitations", json={}, headers={"Origin": "https://evil.example"}
        ).status_code
        == 403
    )
    assert (
        a.post(
            "/api/invitations", content="{}", headers={"Content-Type": "text/plain"}
        ).status_code
        == 415
    )
    data = ok(a.get("/api/export/json"))
    encoded = json.dumps(data)
    assert not any(
        secret in encoded
        for secret in ("password_hash", "token_hash", "csrf_token", "bootstrap_token")
    )
    assert a.get("/api/nonexistent").status_code == 404
    assert (
        a.get("/api/nonexistent").headers["content-type"].startswith("application/json")
    )


def test_setup_and_join_concurrency_and_one_time_invitation(clients):
    a, other = clients(), clients()
    body = {
        "bootstrap_token": "test-bootstrap-secret-12345",
        "household_name": "Дом",
        "name": "Аня",
        "login": "alice",
        "password": PASSWORD,
    }
    with ThreadPoolExecutor(2) as pool:
        results = list(pool.map(lambda c: c.post("/api/setup", json=body), (a, other)))
    assert sorted(r.status_code for r in results) == [201, 409]
    first = a if results[0].status_code == 201 else other
    csrf(first)
    invite = ok(first.post("/api/invitations", json={}))
    b, c = clients(), clients()

    def accept(item):
        cl, login = item
        return cl.post(
            "/api/invitations/accept",
            json={
                "token": invite["token"],
                "name": login,
                "login": login,
                "password": PASSWORD,
            },
        )

    with ThreadPoolExecutor(2) as pool:
        responses = list(pool.map(accept, ((b, "boris"), (c, "third"))))
    assert sorted(r.status_code for r in responses) == [201, 409]
    assert first.post("/api/invitations", json={}).status_code == 409
    assert accept((clients(), "fourth")).status_code == 409
    assert len(ok(first.get("/api/export/json"))["users"]) == 2


@pytest.mark.parametrize("value", [0, 6, 1.5, True, "3"])
def test_strict_weights(clients, value):
    a, _, _, _ = pair(clients)
    p = preset(a)
    assert (
        a.put(
            f"/api/presets/{p['id']}/rating/me",
            json={"value": value, "expected_version": p["version"]},
        ).status_code
        == 422
    )
    assert (
        a.post(
            f"/api/presets/{p['id']}/weight-proposals",
            json={
                "value": value,
                "expected_version": p["version"],
                "scope": "future_and_selected",
                "target_definition_revision": 1,
                "backfill_event_ids": [],
            },
        ).status_code
        == 422
    )


def test_own_ratings_and_second_person_agreement(clients):
    a, b, aid, bid = pair(clients)
    p = preset(a)
    spoof = a.put(
        f"/api/presets/{p['id']}/rating/me",
        json={"value": 5, "user_id": bid, "expected_version": p["version"]},
    )
    assert spoof.status_code in (403, 422)
    p = ok(
        a.put(
            f"/api/presets/{p['id']}/rating/me",
            json={"value": 5, "expected_version": p["version"]},
        )
    )
    assert p["ratings"].get(str(bid)) is None
    p = ok(b.get(f"/api/presets/{p['id']}"))
    p = ok(
        b.put(
            f"/api/presets/{p['id']}/rating/me",
            json={"value": 2, "expected_version": p["version"]},
        )
    )
    proposal = ok(
        a.post(
            f"/api/presets/{p['id']}/weight-proposals",
            json={
                "value": 3,
                "expected_version": p["version"],
                "scope": "future_and_selected",
                "target_definition_revision": 1,
                "backfill_event_ids": [],
            },
        )
    )
    # Retrying from the other account must never replace a pending proposal.
    conflict = b.post(
        f"/api/presets/{p['id']}/weight-proposals",
        json={
            "value": 4,
            "expected_version": p["version"],
            "scope": "future_and_selected",
            "target_definition_revision": 1,
        },
    )
    assert conflict.status_code == 409
    assert (
        a.post(
            f"/api/weight-proposals/{proposal['id']}/accept",
            json={"expected_version": proposal["version"]},
        ).status_code
        == 403
    )
    ok(
        b.post(
            f"/api/weight-proposals/{proposal['id']}/accept",
            json={"expected_version": proposal["version"]},
        )
    )
    p = ok(a.get(f"/api/presets/{p['id']}"))
    assert p["active_agreed_weight"] == 3
    e = ok(event(a, p))
    assert e["ratings_snapshot"] == {str(aid): 5, str(bid): 2}
    assert (
        b.patch(
            f"/api/events/{e['id']}",
            json={"expected_version": e["version"], "comment": "чужое исправление"},
        ).status_code
        == 403
    )
    assert (
        b.post(
            f"/api/events/{e['id']}/cancel", json={"expected_version": e["version"]}
        ).status_code
        == 403
    )


def test_uuid_replay_body_conflict_and_version_conflict(clients):
    a, _, _, _ = pair(clients)
    p = preset(a)
    key = str(uuid4())
    e = ok(event(a, p, idempotency_key=key))
    changed = ok(
        a.patch(
            f"/api/presets/{p['id']}",
            json={"expected_version": p["version"], "title": "Новое название"},
        )
    )
    assert ok(event(a, p, idempotency_key=key))["id"] == e["id"]
    assert event(a, p, idempotency_key=key, comment="different").status_code == 409
    assert event(a, p).status_code == 409
    assert (
        a.patch(
            f"/api/presets/{p['id']}",
            json={"expected_version": p["version"], "title": "Потерянная правка"},
        ).status_code
        == 409
    )
    assert ok(a.get(f"/api/presets/{p['id']}"))["title"] == "Новое название"
    assert ok(a.get(f"/api/events/{e['id']}"))["title_snapshot"] == "Помыть посуду"
    cancelled = ok(
        a.post(f"/api/events/{e['id']}/cancel", json={"expected_version": e["version"]})
    )
    assert ok(event(a, p, idempotency_key=key))["deleted_at"] == cancelled["deleted_at"]
    assert ok(a.get("/api/events"))["total"] == 0


@pytest.mark.parametrize(
    "bad",
    [
        [{"user_id": 1, "share_bps": 9999}],
        [{"user_id": 1, "share_bps": 10000.2}],
        [{"user_id": 1, "share_bps": -1}, {"user_id": 2, "share_bps": 10001}],
        [{"user_id": 999, "share_bps": 10000}],
        [{"user_id": 1, "share_bps": 5000}, {"user_id": 1, "share_bps": 5000}],
    ],
)
def test_allocations_are_strict_and_household_scoped(clients, bad):
    a, _, _, _ = pair(clients)
    p = preset(a)
    assert event(a, p, allocations=bad, use_defaults=False).status_code == 422


def test_password_rotation_logout_and_independent_sessions(clients):
    a, b, _, _ = pair(clients)
    second = clients()
    ok(second.post("/api/auth/login", json={"login": "alice", "password": PASSWORD}))
    csrf(second)
    old_csrf = a.headers["X-CSRF-Token"]
    ok(
        a.post(
            "/api/auth/change-password",
            json={
                "current_password": PASSWORD,
                "new_password": "replacement-password-12345",
            },
        )
    )
    assert second.get("/api/auth/me").status_code == 401
    assert a.get("/api/auth/me").status_code == 200
    assert b.get("/api/auth/me").status_code == 200
    assert (
        a.post(
            "/api/invitations", json={}, headers={"X-CSRF-Token": old_csrf}
        ).status_code
        == 403
    )
    csrf(a)
    assert a.headers["X-CSRF-Token"] != old_csrf
    assert a.post("/api/auth/logout", json={}).status_code == 204
    assert a.get("/api/auth/me").status_code == 401
    assert b.get("/api/auth/me").status_code == 200


def test_money_exact_and_reject_invalid_minor_units(clients):
    a, _, _, _ = pair(clients)
    cat = next(
        c for c in ok(a.get("/api/categories"))["items"] if c["kind"] == "finance"
    )
    p = preset(a, category_id=cat["id"], amount_minor=123456)
    e = ok(event(a, p))
    assert e["amount_minor"] == 123456
    for bad in (-1, 1.5, True, "123456"):
        assert event(a, p, amount_minor=bad).status_code == 422


def test_invalid_fields_return_structured_422_without_traceback(clients):
    a, _, _, _ = pair(clients)
    p = preset(a)
    for body in (
        {"occurred_on": "2026-02-31"},
        {"occurred_on": "bad-date"},
        {"comment": "x" * 2001},
    ):
        response = event(a, p, **body)
        assert response.status_code == 422, response.text
        assert response.json()["code"]
        assert "Traceback" not in response.text
    response = a.post(
        "/api/presets",
        json={"title": "", "unit": "цикл", "category_id": p["category_id"]},
    )
    assert response.status_code == 422


def test_missing_and_stale_versions_cannot_overwrite(clients):
    a, b, _, _ = pair(clients)
    p = preset(a)
    e = ok(event(a, p))
    ok(
        a.patch(
            f"/api/events/{e['id']}",
            json={"expected_version": e["version"], "comment": "уточнение"},
        )
    )
    assert (
        a.post(
            f"/api/events/{e['id']}/cancel", json={"expected_version": e["version"]}
        ).status_code
        == 409
    )
    assert (
        a.put(
            f"/api/events/{e['id']}/rating/me",
            json={"expected_version": e["version"], "value": 4},
        ).status_code
        == 409
    )
    item = ok(a.post("/api/shopping", json={"title": "Молоко"}))
    ok(
        b.post(
            f"/api/shopping/{item['id']}/purchase",
            json={"expected_version": item["version"]},
        )
    )
    assert (
        a.post(
            f"/api/shopping/{item['id']}/reopen",
            json={"expected_version": item["version"]},
        ).status_code
        == 409
    )
    assert ok(a.get("/api/shopping"))["items"][0]["purchased_by"] is not None


def test_preset_rating_versions_reject_stale_device_and_clear_preserves_history(
    clients,
):
    a, _, _, _ = pair(clients)
    p = preset(a)
    updated = ok(
        a.put(
            f"/api/presets/{p['id']}/rating/me",
            json={"value": 5, "expected_version": p["version"]},
        )
    )
    assert updated["version"] == p["version"] + 1
    assert (
        a.put(
            f"/api/presets/{p['id']}/rating/me",
            json={"value": 1, "expected_version": p["version"]},
        ).status_code
        == 409
    )
    e = ok(event(a, updated))
    cleared = ok(
        a.request(
            "DELETE",
            f"/api/presets/{p['id']}/rating/me",
            json={"expected_version": updated["version"]},
        )
    )
    assert cleared["ratings"] == {}
    assert (
        ok(a.get(f"/api/events/{e['id']}"))["ratings_snapshot"] == e["ratings_snapshot"]
    )


def test_empty_allocation_foreign_beneficiary_and_null_patch_are_rejected(clients):
    a, _, _, _ = pair(clients)
    p = preset(a)
    assert event(a, p, use_defaults=False, allocations=[]).status_code == 422
    assert event(a, p, beneficiary=9999).status_code == 422
    assert (
        a.post("/api/tasks", json={"preset_id": p["id"], "assignee": 9999}).status_code
        == 422
    )
    e = ok(event(a, p))
    for field in ("occurred_on", "allocations", "comment"):
        assert (
            a.patch(
                f"/api/events/{e['id']}",
                json={"expected_version": e["version"], field: None},
            ).status_code
            == 422
        )
