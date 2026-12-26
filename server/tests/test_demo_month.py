from datetime import datetime, timezone
import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from app.config import get_settings
from app.demo_month import populate_month
from app.models import Event, Reaction, Session as LoginSession, Task, User
from test_api_security import clients, pair, ok


def test_month_demo_first_visit_and_sessions_survive(clients, monkeypatch):
    a, b, aid, bid = pair(clients)
    monkeypatch.setenv('DEMO_MODE', 'true')
    get_settings.cache_clear()
    with Session(clients.engine) as db:
        t, p = db.get(User, aid), db.get(User, bid)
        t.login_normalized, t.name = 'timofey', 'Тимофей'
        p.login_normalized, p.name = 'polina', 'Полина'
        db.commit()
        sessions = db.scalar(select(func.count()).select_from(LoginSession))
        first = populate_month(db)
        db.commit()
        assert first['events'] >= 90
        second = populate_month(db)
        db.commit()
        assert first == second
        assert db.scalar(select(func.count()).select_from(LoginSession)) == sessions
        assert db.scalar(select(func.count()).select_from(Event)) == first['events']
        assert db.scalar(select(func.count()).select_from(Reaction)) > 20
    assert ok(a.get('/api/auth/me'))['user']['name'] == 'Тимофей'
    progress = ok(a.get('/api/activity/progress'))
    assert progress['streak'] == 11
    assert not progress['today_done']
    assert progress['total'] >= 40
    feed = ok(a.get('/api/activity/reactions'))
    assert feed['unread'] == 3
    assert all(i['sender']['name'] == 'Полина' for i in feed['items'][:3])
    assert feed['items'][0]['event']['title_snapshot'] == 'Помыть посуду'
    assert any(a['unlocked'] for a in progress['achievements'])
    tasks = ok(a.get('/api/tasks'))['items']
    assert sum(t['status'] == 'open' and t['due_date'] == first['today'] for t in tasks) == 3
    assert any(t['status'] == 'done' and t['completion'] for t in tasks)
    presets = ok(a.get('/api/presets'))['items']
    assert sum(p['favorite'] for p in presets) == 4
    # Dynamic defaults must still record the logged-in person after refresh.
    p = next(p for p in presets if p['title'] == 'Помыть посуду')
    assert p['default_allocations'] == 'recorder'


def test_month_refresh_refuses_non_demo_without_changing_data(clients):
    a, b, aid, bid = pair(clients)
    with Session(clients.engine) as db:
        with pytest.raises(ValueError, match='non-production'):
            populate_month(db)
    assert ok(a.get('/api/auth/me'))['user']['id'] == aid
