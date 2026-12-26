import os, sqlite3, secrets, tempfile
from datetime import date, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo
import typer
from sqlalchemy import select
from .config import get_settings
from .db import SessionLocal
from .models import *
from .security import passwords, utcnow
from .locking import acquire

app = typer.Typer(no_args_is_help=True)


def _readonly(path: Path):
    if not path.is_file():
        raise typer.BadParameter("database file does not exist")
    return sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)


def _validate_backup(db):
    if db.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
        raise typer.BadParameter("backup integrity check failed")
    tables = {
        x[0] for x in db.execute("SELECT name FROM sqlite_master WHERE type='table'")
    }
    if (
        not {
            "alembic_version",
            "households",
            "users",
            "sessions",
            "invitations",
            "events",
        }
        <= tables
    ):
        raise typer.BadParameter("not a Ladno backup")
    if db.execute("PRAGMA foreign_key_check").fetchone():
        raise typer.BadParameter("backup has broken references")


@app.command()
def backup(output: Path):
    source = Path(get_settings().database_path)
    if output.resolve() == source.resolve():
        raise typer.BadParameter("backup destination must differ from the database")
    output.parent.mkdir(parents=True, exist_ok=True)
    with _readonly(source) as src, sqlite3.connect(output) as dst:
        src.backup(dst)
        _validate_backup(dst)
    typer.echo(str(output))


@app.command()
def restore(source: Path, confirm: bool = typer.Option(False, "--confirm")):
    if not confirm:
        raise typer.BadParameter("restore requires --confirm")
    target = Path(get_settings().database_path)
    if source.resolve() == target.resolve():
        raise typer.BadParameter("restore source must differ from the database")
    try:
        lock = acquire(exclusive=True, nonblocking=True)
    except BlockingIOError:
        raise typer.BadParameter("application is running; stop it before restore")
    temporary = None
    try:
        # Validate a read-only source before touching the existing database.
        with _readonly(source) as src:
            _validate_backup(src)
            fd, name = tempfile.mkstemp(
                prefix=".ladno-restore-", suffix=".sqlite3", dir=target.parent
            )
            os.close(fd)
            temporary = Path(name)
            with sqlite3.connect(temporary) as dst:
                src.backup(dst)
                timestamp = utcnow().isoformat()
                dst.execute(
                    "UPDATE sessions SET revoked_at=? WHERE revoked_at IS NULL",
                    (timestamp,),
                )
                dst.execute(
                    "UPDATE invitations SET revoked_at=? WHERE used_at IS NULL AND revoked_at IS NULL",
                    (timestamp,),
                )
                dst.commit()
                _validate_backup(dst)
        if target.exists():
            previous = target.with_name(
                target.name + ".before-restore-" + utcnow().strftime("%Y%m%dT%H%M%S%f")
            )
            with _readonly(target) as src, sqlite3.connect(previous) as dst:
                src.backup(dst)
        os.replace(temporary, target)
        temporary = None
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)
        lock.close()


@app.command("reset-password")
def reset_password(
    login: str,
    password: str = typer.Option(
        None, prompt=True, hide_input=True, confirmation_prompt=True
    ),
):
    if len(password) not in range(12, 257):
        raise typer.BadParameter("password must be 12-256 characters")
    with SessionLocal() as db:
        u = db.scalar(
            select(User).where(User.login_normalized == login.strip().casefold())
        )
        if not u:
            raise typer.BadParameter("unknown login")
        u.password_hash = passwords.hash(password)
        for s in db.scalars(
            select(Session).where(Session.user_id == u.id, Session.revoked_at.is_(None))
        ):
            s.revoked_at = utcnow()
        db.commit()


@app.command()
def demo():
    s = get_settings()
    if not s.demo_mode or s.app_env == "production":
        raise typer.BadParameter("requires DEMO_MODE=true and non-production APP_ENV")
    current_day = utcnow().astimezone(ZoneInfo("Europe/Moscow")).date()
    month_start = current_day.replace(day=1)
    previous_end = month_start - timedelta(days=1)
    previous_start = previous_end.replace(day=1)
    with SessionLocal() as db:
        existing = db.scalar(select(Household))
        if existing:
            typer.echo("Existing database preserved; demo seed skipped")
            return
        h = Household(id=1, name="Демо Тимофея и Полины")
        db.add(h)
        db.flush()
        users = [
            User(
                household_id=1,
                slot=1,
                name="Тимофей",
                login_normalized="timofey",
                password_hash=passwords.hash("demo-timofey-2026"),
            ),
            User(
                household_id=1,
                slot=2,
                name="Полина",
                login_normalized="polina",
                password_hash=passwords.hash("demo-polina-2026"),
            ),
        ]
        db.add_all(users)
        db.flush()
        cats = []
        for n, k in (
            ("Быт", "chore"),
            ("Организация", "organization"),
            ("Финансы", "finance"),
        ):
            c = Category(household_id=1, name=n, kind=k)
            db.add(c)
            cats.append(c)
        db.flush()
        specs = [
            ("Вынести мусор", "один вынос", 0, "base", 2),
            ("Помыть посуду", "один цикл", 0, "base", 3),
            ("Постирать и развесить", "одна загрузка", 0, "base", 4),
            ("Приготовить ужин", "один ужин", 0, "base", 4),
            ("Спланировать продукты", "одна неделя", 1, "base", 3),
            ("Оформить заказ продуктов", "один заказ", 1, "base", 2),
            ("Организовать визит мастера", "один визит", 1, "base", 4),
            ("Обеспечить продукты", "одна неделя", 2, "base", 5),
            ("Оплатить коммунальные услуги", "один месяц", 2, "base", 5),
            ("Оплатить терапию", "один сеанс", 2, "base", 4),
            ("Организовать свидание", "один вечер", 1, "extra", 5),
            ("Сделать сюрприз", "один поступок", 1, "extra", None),
        ]
        ps = []
        for title, unit, ci, mode, w in specs:
            p = Preset(
                household_id=1,
                category_id=cats[ci].id,
                title=title,
                unit=unit,
                description="Демонстрационное действие",
                kind=cats[ci].kind,
                mode=mode,
                is_saved=True,
                default_allocations={str(users[len(ps) % 2].id): 10000},
                active_agreed_weight=w,
                agreement_version=1 if w else 0,
                created_by=users[0].id,
            )
            db.add(p)
            db.flush()
            db.add(
                PresetDefinition(
                    preset_id=p.id,
                    revision=1,
                    title=title,
                    unit=unit,
                    description=p.description,
                    kind=p.kind,
                    mode=mode,
                )
            )
            db.add_all(
                [
                    PresetRating(
                        preset_id=p.id,
                        user_id=users[0].id,
                        value=(len(ps) % 5) + 1,
                        revision=1,
                    ),
                    PresetRating(
                        preset_id=p.id,
                        user_id=users[1].id,
                        value=((len(ps) + 2) % 5) + 1,
                        revision=1,
                    ),
                ]
            )
            ps.append(p)
        db.flush()
        for p in ps:
            if p.active_agreed_weight is not None:
                db.add(
                    WeightProposal(
                        preset_id=p.id,
                        target_revision=1,
                        scope="future_and_selected",
                        value=p.active_agreed_weight,
                        proposer_id=users[0].id,
                        status="accepted",
                        version=2,
                        decided_by=users[1].id,
                        decided_at=utcnow(),
                        backfill_event_ids=[],
                        selected_event_versions={},
                    )
                )
        db.add_all(
            [
                Favorite(preset_id=ps[i].id, user_id=user.id, position=i)
                for user in users
                for i in range(4)
            ]
        )
        db.add(
            Schedule(
                preset_id=ps[0].id,
                rule_type="weekdays",
                weekdays=[current_day.weekday()],
                start_date=current_day,
                effective_from=current_day,
            )
        )
        db.add(
            WeightProposal(
                preset_id=ps[-1].id,
                target_revision=1,
                scope="future_and_selected",
                value=4,
                proposer_id=users[0].id,
                status="pending",
                backfill_event_ids=[],
                selected_event_versions={},
            )
        )
        demo_events = []
        for i in range(24):
            p = ps[i % len(ps)]
            who = users[i % 2]
            ratings = {
                str(users[0].id): (i % 5) + 1,
                str(users[1].id): ((i + 2) % 5) + 1,
            }
            if i in (3, 13):
                ratings.pop(str(users[1].id))
            allocations = (
                {str(users[0].id): 5000, str(users[1].id): 5000}
                if i == 2
                else {str(who.id): 10000}
            )
            e = Event(
                household_id=1,
                preset_id=p.id,
                definition_revision=1,
                recorded_by=who.id,
                occurred_on=(
                    current_day - timedelta(days=i % current_day.day)
                    if i < 12
                    else previous_start
                    + timedelta(days=min((i - 12) * 2, previous_end.day - 1))
                ),
                title_snapshot=p.title,
                unit_snapshot=p.unit,
                description_snapshot=p.description,
                category_name_snapshot=cats[
                    [c.id for c in cats].index(p.category_id)
                ].name,
                category_id_snapshot=p.category_id,
                kind_snapshot=p.kind,
                mode_snapshot=p.mode,
                agreed_weight=p.active_agreed_weight if i not in (3, 13) else None,
                agreement_version=p.agreement_version,
                ratings_snapshot=ratings,
                allocations=allocations,
                amount_minor=(150000 + i * 1000) if p.kind == "finance" else None,
                beneficiary=None,
                comment="Вымышленные данные демо",
            )
            db.add(e)
            demo_events.append(e)
        db.flush()
        db.add_all(
            [
                Reaction(
                    event_id=demo_events[0].id, user_id=users[1].id, kind="pleasant"
                ),
                Reaction(
                    event_id=demo_events[2].id, user_id=users[0].id, kind="helped"
                ),
            ]
        )
        db.add_all(
            [
                ShoppingItem(
                    household_id=1,
                    title="Молоко",
                    quantity="2 шт.",
                    created_by=users[0].id,
                ),
                ShoppingItem(
                    household_id=1,
                    title="Кофе",
                    quantity="1 пачка",
                    created_by=users[1].id,
                ),
            ]
        )
        db.add(
            Task(
                household_id=1,
                preset_id=ps[0].id,
                due_date=current_day + timedelta(days=1),
                created_by=users[0].id,
            )
        )
        db.commit()
    typer.echo("Demo: timofey / demo-timofey-2026; polina / demo-polina-2026")


@app.command("demo-month")
def demo_month():
    """Replace only the isolated demo's content with a lived-in month; keep logins."""
    from .demo_month import populate_month
    with SessionLocal() as db:
        try:
            result = populate_month(db)
        except ValueError as error:
            raise typer.BadParameter(str(error)) from error
        db.commit()
    typer.echo(str(result))


if __name__ == "__main__":
    app()
