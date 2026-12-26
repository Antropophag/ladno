from datetime import date, timedelta
from types import SimpleNamespace
from app.activity import progress
from test_api_security import clients, pair, preset, event, ok


def entry(day, shares=None, deleted=False):
    return SimpleNamespace(occurred_on=day, allocations=shares or {"1": 10000}, deleted_at=day if deleted else None)


def test_streak_distinct_days_and_yesterday_grace():
    today = date(2026, 11, 24)
    days = [entry(today - timedelta(days=i)) for i in range(1, 8)]
    days += [entry(today - timedelta(days=1)), entry(today, {"2": 10000}), entry(today, deleted=True), entry(today + timedelta(days=1))]
    result = progress(days, 1, today, 5)
    assert result['streak'] == result['best_streak'] == 7
    assert result['total'] == 8
    assert not result['today_done']
    assert result['achievements'][3]['unlocked']
    assert result['achievements'][4]['unlocked']
    assert progress(days, 1, today + timedelta(days=3), 0)['streak'] == 0
    assert progress([entry(today, {"1": 5000, "2": 5000})], 1, today, 0)['total'] == 1
    assert progress([entry(today, {"1": 0, "2": 10000})], 1, today, 0)['total'] == 0


def test_thanks_unread_read_idempotence_change_and_cancellation(clients):
    a, b, aid, bid = pair(clients)
    e = ok(event(a, preset(a)))
    path = f"/api/events/{e['id']}/reaction/me"
    ok(b.put(path, json={'kind': 'pleasant'}))
    feed = ok(a.get('/api/activity/reactions'))
    assert feed['unread'] == 1
    assert feed['items'][0]['sender']['id'] == bid
    assert feed['items'][0]['event']['allocations'] == {str(aid): 10000}
    assert ok(b.get('/api/activity/reactions'))['unread'] == 0
    assert a.post('/api/activity/reactions/seen', json={'through': feed['through']}).status_code == 204
    assert ok(a.get('/api/activity/reactions'))['unread'] == 0
    ok(b.put(path, json={'kind': 'pleasant'}))
    assert ok(a.get('/api/activity/reactions'))['unread'] == 0
    ok(b.put(path, json={'kind': 'helped'}))
    assert ok(a.get('/api/activity/reactions'))['unread'] == 1
    assert a.post('/api/activity/reactions/seen', json={'through': feed['through']}).status_code == 204
    assert ok(a.get('/api/activity/reactions'))['unread'] == 1
    assert b.delete(path, headers={"Content-Type": "application/json"}).status_code == 204
    assert ok(a.get('/api/activity/reactions'))['total'] == 0
    ok(b.put(path, json={'kind': 'special'}))
    ok(a.post(f"/api/events/{e['id']}/cancel", json={'expected_version': e['version']}))
    assert ok(a.get('/api/activity/reactions'))['total'] == 0
    assert ok(a.get('/api/activity/progress'))['total'] == 0
    assert b.put(path, json={'kind': 'pleasant'}).status_code == 409
    assert clients().get('/api/activity/reactions').status_code == 401


def test_actual_performer_and_completed_task(clients):
    a, b, aid, bid = pair(clients)
    p = preset(a, default_allocations=[{'user_id': bid, 'share_bps': 10000}])
    task = ok(a.post('/api/tasks', json={'preset_id': p['id'], 'assignee': aid}))
    e = ok(a.post(f"/api/tasks/{task['id']}/complete", json={'expected_version': task['version'], 'use_defaults': True, 'intent': 'quick', 'idempotency_key': 'dc71ad7e-337c-4e47-b90f-cdf03d5e1b2c'}))
    result = ok(a.get('/api/tasks'))['items'][0]
    assert result['completion']['allocations'] == {str(bid): 10000}
    assert ok(a.get('/api/activity/progress'))['total'] == 0
    assert ok(b.get('/api/activity/progress'))['total'] == 1
    ok(a.put(f"/api/events/{e['id']}/reaction/me", json={'kind': 'pleasant'}))
    assert ok(b.get('/api/activity/reactions'))['unread'] == 1
    assert ok(a.get('/api/activity/reactions'))['unread'] == 0


def test_upgrade_preserves_existing_reactions(clients):
    from pathlib import Path
    from alembic import command
    from alembic.config import Config
    a, b, aid, bid = pair(clients)
    e = ok(event(a, preset(a)))
    ok(b.put(f"/api/events/{e['id']}/reaction/me", json={"kind": "pleasant"}))
    cfg = Config(str(Path(__file__).parents[1] / "alembic.ini"))
    cfg.set_main_option("script_location", str(Path(__file__).parents[1] / "migrations"))
    command.downgrade(cfg, "0003")
    command.upgrade(cfg, "head")
    feed = ok(a.get("/api/activity/reactions"))
    assert feed["total"] == feed["unread"] == 1
    assert feed["items"][0]["event"]["id"] == e["id"]
    assert not feed["items"][0]["created_at"].startswith("1970")
