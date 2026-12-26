from pathlib import Path
import sqlite3
import pytest
import typer
from test_api_security import clients, setup
from app.config import get_settings
from app.cli import backup, restore
from app.locking import acquire


def test_backup_restore_integrity_and_session_revocation(clients, tmp_path):
    a = clients()
    setup(a)
    source = Path(get_settings().database_path)
    saved = tmp_path / "backup.sqlite3"
    backup(saved)
    with sqlite3.connect(saved) as db:
        assert db.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
        before = db.execute("SELECT COUNT(*) FROM users").fetchone()
    # The application must be stopped for restore: close its connection pool.
    clients.engine.dispose()
    restore(saved, True)
    with sqlite3.connect(source) as db:
        assert db.execute("SELECT COUNT(*) FROM users").fetchone() == before
        assert (
            db.execute(
                "SELECT COUNT(*) FROM sessions WHERE revoked_at IS NULL"
            ).fetchone()[0]
            == 0
        )
    assert list(tmp_path.glob("test.sqlite3.before-restore-*"))
    assert a.get("/api/auth/me").status_code == 401


def test_restore_rejects_missing_empty_and_running_without_touching_db(
    clients, tmp_path
):
    a = clients()
    setup(a)
    source = Path(get_settings().database_path)
    original = source.read_bytes()
    absent = tmp_path / "missing.sqlite3"
    with pytest.raises(typer.BadParameter):
        restore(absent, True)
    assert not absent.exists() and source.read_bytes() == original
    empty = tmp_path / "empty.sqlite3"
    with sqlite3.connect(empty):
        pass
    with pytest.raises(typer.BadParameter):
        restore(empty, True)
    assert source.read_bytes() == original
    good = tmp_path / "backup.sqlite3"
    backup(good)
    lock = acquire()
    try:
        with pytest.raises(typer.BadParameter, match="running"):
            restore(good, True)
    finally:
        lock.close()
    assert source.read_bytes() == original
    with pytest.raises(typer.BadParameter):
        backup(source)
    with pytest.raises(typer.BadParameter):
        restore(good, False)


def test_production_config_and_secure_cookie(monkeypatch):
    from fastapi import Response
    from app.config import Settings
    from app.security import cookie

    with pytest.raises(RuntimeError, match="https"):
        Settings(
            app_env="production", public_url="http://example.test", _env_file=None
        ).validate_runtime()
    with pytest.raises(RuntimeError, match="DEMO_MODE"):
        Settings(
            app_env="production",
            public_url="https://example.test",
            demo_mode=True,
            _env_file=None,
        ).validate_runtime()
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("PUBLIC_URL", "https://example.test")
    get_settings.cache_clear()
    response = Response()
    cookie(response, "test-token-not-a-real-session")
    header = response.headers["set-cookie"]
    assert header.startswith("__Host-ladno_session=")
    assert all(
        flag in header for flag in ("HttpOnly", "Secure", "SameSite=lax", "Path=/")
    )
    assert "Domain=" not in header
    get_settings.cache_clear()
