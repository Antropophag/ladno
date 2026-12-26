"""Snapshot, late-fill and cancellation regressions T06–T11."""

from datetime import date, timedelta
from uuid import uuid4
from test_api_security import clients, pair, preset, event, ok
from app.main import local_today
from app.models import Schedule
from app.services import due


def agree(a, b, p, value, scope="future_and_selected", ids=None, revision=None):
    x = ok(
        a.post(
            f"/api/presets/{p['id']}/weight-proposals",
            json={
                "expected_version": p["version"],
                "value": value,
                "scope": scope,
                "target_definition_revision": revision or p["definition_revision"],
                "backfill_event_ids": ids or [],
            },
        )
    )
    return ok(
        b.post(
            f"/api/weight-proposals/{x['id']}/accept",
            json={"expected_version": x["version"]},
        )
    )


def test_inline_preset_replay_uses_original_request(clients):
    a, _, _, _ = pair(clients)
    body = {
        "preset": {
            "category_id": ok(a.get("/api/categories"))["items"][0]["id"],
            "title": "Помыть окно",
            "unit": "окно",
        },
        "idempotency_key": str(uuid4()),
    }
    first = ok(a.post("/api/events", json=body))
    assert ok(a.post("/api/events", json=body))["id"] == first["id"]
    changed = {**body, "preset": {**body["preset"], "title": "Помыть пол"}}
    assert a.post("/api/events", json=changed).status_code == 409
    assert ok(a.get("/api/events"))["total"] == 1
    assert ok(a.get("/api/presets?saved_only=false"))["total"] == 1


def test_t06_idempotency_and_weight_snapshots(clients):
    a, b, _, _ = pair(clients)
    p = preset(a)
    agree(a, b, p, 2)
    p = ok(a.get(f"/api/presets/{p['id']}"))
    key = str(uuid4())
    body = {
        "preset_id": p["id"],
        "expected_preset_version": p["version"],
        "use_defaults": True,
        "intent": "standalone",
        "idempotency_key": key,
    }
    e1 = ok(a.post("/api/events", json=body))
    assert ok(a.post("/api/events", json=body))["id"] == e1["id"]
    e2 = ok(a.post("/api/events", json={**body, "idempotency_key": str(uuid4())}))
    agree(a, b, p, 5)
    p = ok(a.get(f"/api/presets/{p['id']}"))
    e3 = ok(
        b.post(
            "/api/events",
            json={
                **body,
                "expected_preset_version": p["version"],
                "idempotency_key": str(uuid4()),
            },
        )
    )
    assert [e1["agreed_weight"], e2["agreed_weight"], e3["agreed_weight"]] == [2, 2, 5]
    p = ok(
        a.patch(
            f"/api/presets/{p['id']}",
            json={"expected_version": p["version"], "title": "Новое имя"},
        )
    )
    ok(
        a.post(
            f"/api/presets/{p['id']}/archive", json={"expected_version": p["version"]}
        )
    )
    r = ok(
        a.get(
            f"/api/reports/contribution?from={date.today()}&to={date.today() + timedelta(days=1)}"
        )
    )
    assert [x["score_units"] for x in r["members"]] == [40000, 50000]


def test_t07_late_personal_and_agreed_backfill(clients):
    a, b, aid, bid = pair(clients)
    p = preset(a)
    e = ok(event(a, p))
    e = ok(
        b.put(
            f"/api/events/{e['id']}/rating/me",
            json={"expected_version": e["version"], "value": 2},
        )
    )
    x = ok(
        a.post(
            f"/api/presets/{p['id']}/weight-proposals",
            json={
                "expected_version": p["version"],
                "value": 3,
                "scope": "backfill_only",
                "target_definition_revision": 1,
                "backfill_event_ids": [e["id"]],
            },
        )
    )
    ok(
        b.post(
            f"/api/weight-proposals/{x['id']}/accept",
            json={"expected_version": x["version"]},
        )
    )
    e = ok(a.get(f"/api/events/{e['id']}"))
    assert e["agreed_weight"] == 3
    assert e["ratings_snapshot"][str(bid)] == 2
    assert len(ok(a.get(f"/api/events/{e['id']}/history"))["items"]) >= 2


def test_t08_finance_amount_does_not_scale_weight(clients):
    a, b, aid, bid = pair(clients)
    cat = [x for x in ok(a.get("/api/categories"))["items"] if x["kind"] == "finance"][
        0
    ]
    p = ok(
        a.post(
            "/api/presets",
            json={
                "title": "Оплата",
                "unit": "сеанс",
                "category_id": cat["id"],
                "default_allocations": [{"user_id": bid, "share_bps": 10000}],
            },
        )
    )
    agree(a, b, p, 4)
    p = ok(a.get(f"/api/presets/{p['id']}"))
    ok(
        a.post(
            "/api/events",
            json={
                "preset_id": p["id"],
                "expected_preset_version": p["version"],
                "use_defaults": True,
                "amount_minor": 123456,
                "idempotency_key": str(uuid4()),
            },
        )
    )
    r = ok(
        a.get(
            f"/api/reports/contribution?from={date.today()}&to={date.today() + timedelta(days=1)}"
        )
    )
    assert next(x for x in r["members"] if x["user_id"] == bid)["score_units"] == 40000
    assert r["finance"]["amount_minor"] == 123456


def test_t10_old_revision_backfill_preserves_current_weight(clients):
    a, b, _, _ = pair(clients)
    p = preset(a)
    old = ok(event(a, p))
    p = ok(
        a.patch(
            f"/api/presets/{p['id']}",
            json={"expected_version": p["version"], "unit": "новая единица"},
        )
    )
    agree(a, b, p, 5)
    p = ok(a.get(f"/api/presets/{p['id']}"))
    agree(a, b, p, 2, "backfill_only", [old["id"]], 1)
    assert ok(a.get(f"/api/presets/{p['id']}"))["agreed_weight"] == 5
    assert ok(a.get(f"/api/events/{old['id']}"))["agreed_weight"] == 2
    ok(event(b, p))
    r = ok(
        a.get(
            f"/api/reports/contribution?from={date.today()}&to={date.today() + timedelta(days=1)}"
        )
    )
    assert [x["pct"] for x in r["members"]] == [28.6, 71.4]


def test_personal_backfill_old_revision_checks_versions_and_only_fills_null(clients):
    a, b, aid, _ = pair(clients)
    p = preset(a)
    missing = ok(event(a, p))
    already = ok(event(a, p))
    already = ok(
        a.put(
            f"/api/events/{already['id']}/rating/me",
            json={"expected_version": already["version"], "value": 4},
        )
    )
    p = ok(
        a.patch(
            f"/api/presets/{p['id']}",
            json={"expected_version": p["version"], "description": "новый смысл"},
        )
    )
    body = {
        "expected_version": p["version"],
        "value": 2,
        "target_definition_revision": 1,
        "event_ids": [missing["id"], already["id"]],
        "event_versions": {
            str(missing["id"]): missing["version"],
            str(already["id"]): already["version"],
        },
    }
    result = ok(a.post(f"/api/presets/{p['id']}/ratings/me/backfill", json=body))
    assert result == {"updated": 1, "definition_revision": 1}
    assert ok(a.get(f"/api/events/{missing['id']}"))["ratings_snapshot"][str(aid)] == 2
    assert ok(a.get(f"/api/events/{already['id']}"))["ratings_snapshot"][str(aid)] == 4
    stale = {
        **body,
        "event_ids": [missing["id"]],
        "event_versions": {str(missing["id"]): missing["version"]},
    }
    assert (
        a.post(f"/api/presets/{p['id']}/ratings/me/backfill", json=stale).status_code
        == 409
    )


def test_t09_month_end_and_empty_report(clients):
    a, _, _, _ = pair(clients)
    r = ok(a.get("/api/reports/contribution?from=2027-02-01&to=2027-03-01"))
    assert all(x["pct"] is None for x in r["members"])
    s = Schedule(
        preset_id=1,
        rule_type="monthly",
        month_day=31,
        start_date=date(2027, 1, 1),
        effective_from=date(2027, 1, 1),
    )
    assert due(s, date(2027, 2, 28))
    assert not due(s, date(2027, 2, 27))


def test_month_agenda_keeps_status_per_day_and_loads_preset_once(clients, monkeypatch):
    from app import main

    a, b, _, _ = pair(clients)
    start = local_today()
    end = start + timedelta(days=31)
    p = preset(a, schedule={"type": "weekdays", "weekdays": list(range(7))})
    ok(b.post(f"/api/agenda/{p['id']}/{start}/skip", json={"expected_version": 1}))
    original = main.preset_json
    calls = []

    def counted(db, row, user):
        calls.append(row.id)
        return original(db, row, user)

    monkeypatch.setattr(main, "preset_json", counted)
    items = ok(a.get(f"/api/agenda?from={start}&to={end}"))["items"]
    assert [item["status"] for item in items] == ["skipped"] + ["open"] * 30
    assert items[-1]["due_date"] == str(end - timedelta(days=1))
    assert calls == [p["id"]]


def test_skipped_occurrence_blocks_linked_completions_not_standalone(clients):
    a, b, _, _ = pair(clients)
    today = local_today()
    p = preset(a, schedule={"type": "weekdays", "weekdays": [today.weekday()]})
    path = f"/api/agenda/{p['id']}/{today}"
    skipped = ok(b.post(f"{path}/skip", json={"expected_version": 1}))
    for version in (1, skipped["version"], None):
        body = {"idempotency_key": str(uuid4())}
        if version is not None:
            body["expected_version"] = version
        assert a.post(f"{path}/complete", json=body).status_code == 409
    assert event(a, p, intent="quick").status_code == 409
    assert event(a, p, occurrence_date=str(today)).status_code == 409
    assert ok(a.get("/api/events"))["total"] == 0
    assert ok(event(a, p))["id"] != ok(event(a, p))["id"]
    agenda = ok(a.get(f"/api/agenda?from={today}&to={today + timedelta(days=1)}"))
    assert agenda["items"][0]["status"] == "skipped"


def test_agenda_complete_checks_virtual_and_reopened_versions(clients):
    a, b, _, _ = pair(clients)
    today = local_today()
    p = preset(a, schedule={"type": "weekdays", "weekdays": [today.weekday()]})
    path = f"/api/agenda/{p['id']}/{today}"
    body = {"idempotency_key": str(uuid4()), "expected_version": 2}
    conflict = a.post(f"{path}/complete", json=body)
    assert conflict.status_code == 409
    assert conflict.json()["current_version"] == 1
    skipped = ok(b.post(f"{path}/skip", json={"expected_version": 1}))
    opened = ok(b.post(f"{path}/reopen", json={"expected_version": skipped["version"]}))
    conflict = a.post(f"{path}/complete", json=body)
    assert conflict.status_code == 409
    assert conflict.json()["current_version"] == opened["version"]
    body["expected_version"] = opened["version"]
    first = ok(a.post(f"{path}/complete", json=body))
    assert ok(a.post(f"{path}/complete", json=body))["id"] == first["id"]
    assert ok(a.get("/api/events"))["total"] == 1


def test_t11_repeated_cancel_does_not_reopen_new_completion(clients):
    a, b, _, _ = pair(clients)
    today = str(date.today())
    p = preset(a, schedule={"type": "weekdays", "weekdays": [date.today().weekday()]})
    body = {"use_defaults": True, "idempotency_key": str(uuid4())}
    e1 = ok(a.post(f"/api/agenda/{p['id']}/{today}/complete", json=body))
    ok(
        a.post(
            f"/api/events/{e1['id']}/cancel", json={"expected_version": e1["version"]}
        )
    )
    e2 = ok(
        b.post(
            f"/api/agenda/{p['id']}/{today}/complete",
            json={**body, "idempotency_key": str(uuid4())},
        )
    )
    ok(
        a.post(
            f"/api/events/{e1['id']}/cancel", json={"expected_version": e1["version"]}
        )
    )
    agenda = ok(
        a.get(f"/api/agenda?from={today}&to={date.today() + timedelta(days=1)}")
    )
    assert agenda["items"][0]["status"] == "done"
    assert agenda["items"][0]["completion_event_id"] == e2["id"]
    assert ok(a.get("/api/events"))["total"] == 1


def test_stale_backfill_selection_and_report_ignores_pagination(clients):
    a, b, _, _ = pair(clients)
    p = preset(a)
    events = [ok(event(a, p)) for _ in range(55)]
    listing = ok(a.get("/api/events"))
    assert listing["total"] == 55 and len(listing["items"]) == 50
    report = ok(
        a.get(
            f"/api/reports/contribution?from={date.today()}&to={date.today() + timedelta(days=1)}"
        )
    )
    assert report["coverage"]["total"] == 55
    x = ok(
        a.post(
            f"/api/presets/{p['id']}/weight-proposals",
            json={
                "expected_version": p["version"],
                "value": 3,
                "scope": "backfill_only",
                "target_definition_revision": 1,
                "backfill_event_ids": [events[0]["id"]],
            },
        )
    )
    ok(
        a.patch(
            f"/api/events/{events[0]['id']}",
            json={"expected_version": events[0]["version"], "comment": "изменено"},
        )
    )
    assert (
        b.post(
            f"/api/weight-proposals/{x['id']}/accept",
            json={"expected_version": x["version"]},
        ).status_code
        == 409
    )


def test_schedule_editor_roundtrip_and_changes_preserve_today(clients):
    a, _, _, _ = pair(clients)
    p = preset(a)
    today = date.today()
    schedule = {
        "type": "weekdays",
        "weekdays": [today.weekday()],
        "start_date": str(today),
    }
    p = ok(
        a.patch(
            f"/api/presets/{p['id']}",
            json={"expected_version": p["version"], "schedule": schedule},
        )
    )
    assert p["schedule"]["weekdays"] == [today.weekday()]
    assert p["schedule"]["effective_from"] == str(today)
    original_revision = p["definition_revision"]
    p = ok(
        a.patch(
            f"/api/presets/{p['id']}",
            json={"expected_version": p["version"], "title": "Новое название"},
        )
    )
    assert p["schedule"]["weekdays"] == [today.weekday()]
    assert p["definition_revision"] == original_revision
    p = ok(
        a.patch(
            f"/api/presets/{p['id']}",
            json={"expected_version": p["version"], "schedule": None},
        )
    )
    assert p["schedule"] is None
    agenda = ok(a.get(f"/api/agenda?from={today}&to={today + timedelta(days=8)}"))
    assert [x["due_date"] for x in agenda["items"]] == [str(today)]


def test_category_kind_change_resets_future_weights_but_keeps_snapshot(clients):
    a,b,_,_=pair(clients)
    p=preset(a)
    p=ok(a.put(f"/api/presets/{p['id']}/rating/me",json={'expected_version':p['version'],'value':5}))
    agree(a,b,p,4)
    p=ok(a.get(f"/api/presets/{p['id']}"))
    old=ok(event(a,p))
    finance=next(c for c in ok(a.get('/api/categories'))['items'] if c['kind']=='finance')
    p=ok(a.patch(f"/api/presets/{p['id']}",json={'expected_version':p['version'],'category_id':finance['id']}))
    assert p['definition_revision']==2 and p['active_agreed_weight'] is None and p['ratings']=={}
    unchanged=ok(a.get(f"/api/events/{old['id']}"))
    assert unchanged['kind_snapshot']=='chore' and unchanged['agreed_weight']==4
