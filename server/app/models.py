from datetime import date, datetime, timezone
from sqlalchemy import *
from sqlalchemy.orm import Mapped, mapped_column
from .db import Base


def now():
    return datetime.now(timezone.utc)


class Household(Base):
    __tablename__ = "households"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(120))
    timezone: Mapped[str] = mapped_column(default="Europe/Moscow")
    locale: Mapped[str] = mapped_column(default="ru-RU")
    currency: Mapped[str] = mapped_column(default="RUB")
    version: Mapped[int] = mapped_column(default=1)
    created_at: Mapped[datetime] = mapped_column(default=now)


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        UniqueConstraint("household_id", "slot"),
        UniqueConstraint("login_normalized"),
        CheckConstraint("slot in (1,2)"),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    household_id: Mapped[int] = mapped_column(ForeignKey("households.id"))
    slot: Mapped[int]
    name: Mapped[str] = mapped_column(String(120))
    login_normalized: Mapped[str] = mapped_column(String(120))
    password_hash: Mapped[str]
    reactions_seen_at: Mapped[datetime | None]
    version: Mapped[int] = mapped_column(default=1)
    created_at: Mapped[datetime] = mapped_column(default=now)


class Session(Base):
    __tablename__ = "sessions"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    csrf_token: Mapped[str]
    expires_at: Mapped[datetime]
    revoked_at: Mapped[datetime | None]
    created_at: Mapped[datetime] = mapped_column(default=now)


class Invitation(Base):
    __tablename__ = "invitations"
    id: Mapped[int] = mapped_column(primary_key=True)
    household_id: Mapped[int] = mapped_column(ForeignKey("households.id"))
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    expires_at: Mapped[datetime]
    used_at: Mapped[datetime | None]
    revoked_at: Mapped[datetime | None]
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(default=now)


class Category(Base):
    __tablename__ = "categories"
    __table_args__ = (CheckConstraint("kind in ('chore','organization','finance')"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    household_id: Mapped[int] = mapped_column(ForeignKey("households.id"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    kind: Mapped[str]
    archived_at: Mapped[datetime | None]
    version: Mapped[int] = mapped_column(default=1)


class Preset(Base):
    __tablename__ = "presets"
    __table_args__ = (CheckConstraint("mode in ('base','extra')"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    household_id: Mapped[int] = mapped_column(ForeignKey("households.id"), index=True)
    category_id: Mapped[int] = mapped_column(ForeignKey("categories.id"))
    title: Mapped[str]
    unit: Mapped[str]
    description: Mapped[str] = mapped_column(default="")
    kind: Mapped[str]
    mode: Mapped[str]
    is_saved: Mapped[bool] = mapped_column(default=True)
    amount_minor: Mapped[int | None]
    beneficiary: Mapped[str | None]
    default_allocations: Mapped[dict] = mapped_column(JSON)
    definition_revision: Mapped[int] = mapped_column(default=1)
    active_agreed_weight: Mapped[int | None]
    agreement_version: Mapped[int] = mapped_column(default=0)
    archived_at: Mapped[datetime | None]
    version: Mapped[int] = mapped_column(default=1)
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(default=now)


class PresetDefinition(Base):
    __tablename__ = "preset_definitions"
    __table_args__ = (UniqueConstraint("preset_id", "revision"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    preset_id: Mapped[int] = mapped_column(ForeignKey("presets.id"))
    revision: Mapped[int]
    title: Mapped[str]
    unit: Mapped[str]
    description: Mapped[str]
    kind: Mapped[str]
    mode: Mapped[str]
    created_at: Mapped[datetime] = mapped_column(default=now)


class PresetRating(Base):
    __tablename__ = "preset_ratings"
    __table_args__ = (
        UniqueConstraint("preset_id", "user_id"),
        CheckConstraint("value between 1 and 5"),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    preset_id: Mapped[int] = mapped_column(ForeignKey("presets.id"))
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    value: Mapped[int]
    revision: Mapped[int]


class Favorite(Base):
    __tablename__ = "favorites"
    __table_args__ = (UniqueConstraint("preset_id", "user_id"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    preset_id: Mapped[int] = mapped_column(ForeignKey("presets.id"))
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    position: Mapped[int] = mapped_column(default=0)


class WeightProposal(Base):
    __tablename__ = "weight_proposals"
    __table_args__ = (CheckConstraint("value between 1 and 5"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    preset_id: Mapped[int] = mapped_column(ForeignKey("presets.id"))
    target_revision: Mapped[int]
    scope: Mapped[str]
    value: Mapped[int]
    proposer_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    status: Mapped[str] = mapped_column(default="pending")
    backfill_event_ids: Mapped[list] = mapped_column(JSON, default=list)
    version: Mapped[int] = mapped_column(default=1)
    created_at: Mapped[datetime] = mapped_column(default=now)
    decided_at: Mapped[datetime | None]
    decided_by: Mapped[int | None]
    selected_event_versions: Mapped[dict] = mapped_column(JSON, default=dict)


class Schedule(Base):
    __tablename__ = "schedules"
    id: Mapped[int] = mapped_column(primary_key=True)
    preset_id: Mapped[int] = mapped_column(ForeignKey("presets.id"))
    rule_type: Mapped[str]
    weekdays: Mapped[list | None] = mapped_column(JSON)
    month_day: Mapped[int | None]
    start_date: Mapped[date]
    effective_from: Mapped[date]
    effective_to: Mapped[date | None]


class Task(Base):
    __tablename__ = "tasks"
    id: Mapped[int] = mapped_column(primary_key=True)
    household_id: Mapped[int] = mapped_column(ForeignKey("households.id"), index=True)
    preset_id: Mapped[int] = mapped_column(ForeignKey("presets.id"))
    due_date: Mapped[date | None]
    assignee: Mapped[str] = mapped_column(default="any")
    note: Mapped[str] = mapped_column(default="")
    status: Mapped[str] = mapped_column(default="open")
    completion_event_id: Mapped[int | None]
    skipped_reason: Mapped[str | None]
    version: Mapped[int] = mapped_column(default=1)
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id"))


class Occurrence(Base):
    __tablename__ = "occurrences"
    __table_args__ = (UniqueConstraint("preset_id", "due_date"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    preset_id: Mapped[int] = mapped_column(ForeignKey("presets.id"))
    due_date: Mapped[date]
    status: Mapped[str]
    completion_event_id: Mapped[int | None]
    version: Mapped[int] = mapped_column(default=1)


class Event(Base):
    __tablename__ = "events"
    __table_args__ = (Index("ix_events_household_date", "household_id", "occurred_on"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    household_id: Mapped[int] = mapped_column(ForeignKey("households.id"))
    preset_id: Mapped[int] = mapped_column(ForeignKey("presets.id"))
    definition_revision: Mapped[int]
    recorded_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    occurred_on: Mapped[date]
    title_snapshot: Mapped[str]
    unit_snapshot: Mapped[str]
    description_snapshot: Mapped[str]
    category_name_snapshot: Mapped[str]
    kind_snapshot: Mapped[str]
    mode_snapshot: Mapped[str]
    agreed_weight: Mapped[int | None]
    agreement_version: Mapped[int]
    ratings_snapshot: Mapped[dict] = mapped_column(JSON)
    allocations: Mapped[dict] = mapped_column(JSON)
    amount_minor: Mapped[int | None]
    currency: Mapped[str] = mapped_column(default="RUB")
    beneficiary: Mapped[str | None]
    comment: Mapped[str] = mapped_column(default="")
    task_id: Mapped[int | None] = mapped_column(ForeignKey("tasks.id"))
    occurrence_date: Mapped[date | None]
    version: Mapped[int] = mapped_column(default=1)
    deleted_at: Mapped[datetime | None]
    deleted_by: Mapped[int | None]
    created_at: Mapped[datetime] = mapped_column(default=now)
    updated_at: Mapped[datetime] = mapped_column(default=now, onupdate=now)
    category_id_snapshot: Mapped[int | None] = mapped_column()


class Reaction(Base):
    __tablename__ = "reactions"
    __table_args__ = (UniqueConstraint("event_id", "user_id"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = mapped_column(ForeignKey("events.id"))
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"))
    kind: Mapped[str]
    updated_at: Mapped[datetime] = mapped_column(default=now, onupdate=now)


class ShoppingItem(Base):
    __tablename__ = "shopping_items"
    id: Mapped[int] = mapped_column(primary_key=True)
    household_id: Mapped[int] = mapped_column(ForeignKey("households.id"), index=True)
    title: Mapped[str]
    quantity: Mapped[str] = mapped_column(default="")
    note: Mapped[str] = mapped_column(default="")
    created_by: Mapped[int] = mapped_column(ForeignKey("users.id"))
    purchased_at: Mapped[datetime | None]
    purchased_by: Mapped[int | None]
    position: Mapped[int] = mapped_column(default=0)
    version: Mapped[int] = mapped_column(default=1)


class Idempotency(Base):
    __tablename__ = "idempotency"
    __table_args__ = (UniqueConstraint("household_id", "user_id", "key"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    household_id: Mapped[int]
    user_id: Mapped[int]
    key: Mapped[str]
    request_hash: Mapped[str]
    event_id: Mapped[int]


class Audit(Base):
    __tablename__ = "audit"
    id: Mapped[int] = mapped_column(primary_key=True)
    household_id: Mapped[int]
    actor_id: Mapped[int | None]
    entity_type: Mapped[str]
    entity_id: Mapped[int]
    action: Mapped[str]
    before: Mapped[dict | None] = mapped_column(JSON)
    after: Mapped[dict | None] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(default=now)
