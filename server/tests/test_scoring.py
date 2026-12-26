from datetime import date, timedelta
import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker
from app.db import Base
from app.models import Household, User, Event, Category, Preset, PresetDefinition
from app.services import report


@pytest.fixture
def db():
    e = create_engine("sqlite:///:memory:")

    @event.listens_for(e, "connect")
    def fk(c, _):
        c.execute("PRAGMA foreign_keys=ON")

    Base.metadata.create_all(e)
    s = sessionmaker(e)()
    s.add(Household(id=1, name="H"))
    s.commit()
    s.add_all(
        [
            User(
                id=1,
                household_id=1,
                slot=1,
                name="A",
                login_normalized="a",
                password_hash="x",
            ),
            User(
                id=2,
                household_id=1,
                slot=2,
                name="B",
                login_normalized="b",
                password_hash="x",
            ),
        ]
    )
    s.add(Category(id=1, household_id=1, name="Быт", kind="chore"))
    s.commit()
    s.add(
        Preset(
            id=1,
            household_id=1,
            category_id=1,
            title="x",
            unit="x",
            kind="chore",
            mode="base",
            default_allocations={"1": 10000},
            created_by=1,
        )
    )
    s.commit()
    yield s
    s.close()


def add(db, who, weight, ratings=None, alloc=None, mode="base", deleted=False):
    e = Event(
        household_id=1,
        preset_id=1,
        definition_revision=1,
        recorded_by=who,
        occurred_on=date(2026, 1, 2),
        title_snapshot="x",
        unit_snapshot="x",
        description_snapshot="",
        category_name_snapshot="Быт",
        kind_snapshot="chore",
        mode_snapshot=mode,
        agreed_weight=weight,
        agreement_version=1,
        ratings_snapshot=ratings or {},
        allocations=alloc or {str(who): 10000},
        amount_minor=None,
        beneficiary=None,
        deleted_at=__import__("datetime").datetime.now() if deleted else None,
    )
    db.add(e)
    db.commit()


def get(db, view="agreed", viewer=None):
    return report(db, 1, date(2026, 1, 1), date(2026, 2, 1), view, viewer)


def test_t01_simple_balance(db):
    add(db, 1, 5)
    add(db, 2, 2)
    r = get(db)
    assert [x["score_units"] for x in r["members"]] == [50000, 20000]
    assert [x["pct"] for x in r["members"]] == [71.4, 28.6]
    assert r["coverage"] == {"included": 2, "total": 2}


def test_t02_two_views(db):
    add(db, 1, 3, {"1": 5, "2": 1})
    add(db, 2, 3, {"1": 2, "2": 5})
    assert [x["pct"] for x in get(db, "agreed")["members"]] == [50.0, 50.0]
    assert [x["pct"] for x in get(db, "personal", 1)["members"]] == [71.4, 28.6]
    assert [x["pct"] for x in get(db, "personal", 2)["members"]] == [16.7, 83.3]


def test_t03_joint(db):
    add(db, 1, 5, alloc={"1": 6000, "2": 4000})
    add(db, 1, 2)
    r = get(db)
    assert [x["score_units"] for x in r["members"]] == [50000, 20000]


def test_t04_incomplete_uses_common_set(db):
    add(db, 1, 5, {"1": 5})
    add(db, 2, 3, {"1": 2, "2": 4})
    r = get(db, "personal", 1)
    assert r["coverage"] == {"included": 1, "total": 2}
    assert [x["score_units"] for x in r["members"]] == [0, 20000]


def test_t05_extra_and_cancelled_excluded(db):
    add(db, 1, 3)
    add(db, 2, 2)
    add(db, 1, 5, mode="extra")
    add(db, 2, 5, deleted=True)
    r = get(db)
    assert [x["score_units"] for x in r["members"]] == [30000, 20000]


def test_empty_is_null(db):
    assert [x["pct"] for x in get(db)["members"]] == [None, None]


def test_t09_period_uses_occurred_date_not_created_time(db):
    e = Event(
        household_id=1,
        preset_id=1,
        definition_revision=1,
        recorded_by=1,
        occurred_on=date(2026, 12, 1),
        title_snapshot="x",
        unit_snapshot="x",
        description_snapshot="",
        category_name_snapshot="Быт",
        kind_snapshot="chore",
        mode_snapshot="base",
        agreed_weight=3,
        agreement_version=1,
        ratings_snapshot={},
        allocations={"1": 10000},
        amount_minor=None,
        beneficiary=None,
        created_at=__import__("datetime").datetime(2026, 11, 30, 22, 30),
    )
    db.add(e)
    db.commit()
    nov = report(db, 1, date(2026, 11, 1), date(2026, 12, 1))
    dec = report(db, 1, date(2026, 12, 1), date(2027, 1, 1))
    assert nov["coverage"]["total"] == 0
    assert dec["coverage"] == {"included": 1, "total": 1}
