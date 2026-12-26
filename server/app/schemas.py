"""Strict public request contracts. IDs, weights and money never coerce floats/bools."""

from datetime import date, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StrictBool,
    StringConstraints,
    field_validator,
    model_validator,
)

ID = Annotated[int, Field(strict=True, gt=0)]
Version = Annotated[int, Field(strict=True, ge=1)]
Weight = Annotated[int, Field(strict=True, ge=1, le=5)]
Money = Annotated[int, Field(strict=True, ge=0, le=9_007_199_254_740_991)]
Name = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)
]
Password = Annotated[str, StringConstraints(min_length=12, max_length=256)]
Day = Annotated[str, StringConstraints(pattern=r"^\d{4}-\d{2}-\d{2}$")]
Beneficiary = ID | Literal["both"] | None


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")

    @model_validator(mode="after")
    def patch_nullability(self):
        if type(self).__name__.endswith("Patch"):
            nonnullable = {
                "title",
                "unit",
                "description",
                "category_id",
                "mode",
                "is_saved",
                "occurred_on",
                "allocations",
                "comment",
                "assignee",
                "note",
                "quantity",
                "position",
                "name",
            }
            for key in self.model_fields_set & nonnullable:
                if getattr(self, key) is None:
                    raise ValueError(f"{key}: значение не может быть пустым")
        return self

    @field_validator("*", mode="before")
    @classmethod
    def validate_calendar_strings(cls, value, info):
        if value is not None and info.field_name in {
            "occurred_on",
            "occurrence_date",
            "due_date",
            "start_date",
        }:
            if not isinstance(value, str):
                raise ValueError("Укажите календарную дату")
            date.fromisoformat(value)
        return value


class Credentials(Input):
    login: Name
    password: Annotated[str, StringConstraints(min_length=1, max_length=256)]


class Setup(Input):
    bootstrap_token: Annotated[str, StringConstraints(min_length=1, max_length=256)]
    household_name: Name
    name: Name
    login: Name
    password: Password


class Join(Input):
    token: Annotated[str, StringConstraints(min_length=1, max_length=256)]
    name: Name
    login: Name
    password: Password


class PasswordChange(Input):
    current_password: Annotated[str, StringConstraints(min_length=1, max_length=256)]
    new_password: Password


class Versioned(Input):
    expected_version: Version


class HouseholdPatch(Versioned):
    name: Name


class ProfilePatch(Versioned):
    name: Name


class CategoryCreate(Input):
    name: Name
    kind: Literal["chore", "organization", "finance"]


class CategoryPatch(Versioned):
    name: Name


class Allocation(Input):
    user_id: ID
    share_bps: Annotated[int, Field(strict=True, ge=0, le=10000)]


class Schedule(Input):
    type: Literal["weekdays", "monthly"]
    start_date: Day | None = None
    weekdays: list[Annotated[int, Field(strict=True, ge=0, le=6)]] | None = None
    month_day: Annotated[int, Field(strict=True, ge=1, le=31)] | None = None

    @model_validator(mode="after")
    def coherent_rule(self):
        if self.type == "weekdays":
            if (
                not self.weekdays
                or len(set(self.weekdays)) != len(self.weekdays)
                or self.month_day is not None
            ):
                raise ValueError("Выберите неповторяющиеся дни недели")
        elif self.month_day is None or self.weekdays:
            raise ValueError("Выберите число месяца")
        return self


class PresetCreate(Input):
    title: Name
    unit: Name
    description: Annotated[str, StringConstraints(max_length=1000)] = ""
    category_id: ID
    mode: Literal["base", "extra"] = "base"
    is_saved: StrictBool = True
    amount_minor: Money | None = None
    beneficiary: Beneficiary = None
    default_allocations: list[Allocation] | Literal["recorder"] | None = None
    schedule: Schedule | None = None


class PresetPatch(Versioned):
    title: Name | None = None
    unit: Name | None = None
    description: Annotated[str, StringConstraints(max_length=1000)] | None = None
    category_id: ID | None = None
    mode: Literal["base", "extra"] | None = None
    is_saved: StrictBool | None = None
    amount_minor: Money | None = None
    beneficiary: Beneficiary = None
    default_allocations: list[Allocation] | Literal["recorder"] | None = None
    schedule: Schedule | None = None
    change_meaning: StrictBool = False

    @model_validator(mode="after")
    def nonnullable_fields(self):
        for name in ("title", "unit", "description", "category_id", "mode", "is_saved"):
            if name in self.model_fields_set and getattr(self, name) is None:
                raise ValueError(f"{name}: значение не может быть пустым")
        return self


class Favorite(Input):
    favorite: StrictBool
    position: Annotated[int, Field(strict=True, ge=0, le=10000)] = 0


class Rating(Versioned):
    value: Weight


class PersonalBackfill(Versioned):
    value: Weight
    event_ids: Annotated[list[ID], Field(min_length=1, max_length=200)]
    target_definition_revision: Version | None = None
    event_versions: dict[str, Version] | None = None


class Proposal(Input):
    expected_version: Version
    value: Weight
    scope: Literal["future_and_selected", "backfill_only"]
    target_definition_revision: Version
    backfill_event_ids: Annotated[list[ID], Field(max_length=200)] = []

    @model_validator(mode="after")
    def distinct_selection(self):
        if len(self.backfill_event_ids) != len(set(self.backfill_event_ids)):
            raise ValueError("Каждая запись выбирается один раз")
        if self.scope == "backfill_only" and not self.backfill_event_ids:
            raise ValueError("Выберите прошлые записи")
        return self


class EventCreate(Input):
    preset_id: ID | None = None
    preset: PresetCreate | None = None
    expected_preset_version: Version | None = None
    use_defaults: StrictBool = True
    occurred_on: Day | None = None
    allocations: list[Allocation] | None = None
    amount_minor: Money | None = None
    beneficiary: Beneficiary = None
    comment: Annotated[str, StringConstraints(max_length=2000)] = ""
    task_id: ID | None = None
    occurrence_date: Day | None = None
    intent: Literal["quick", "standalone"] = "standalone"
    idempotency_key: UUID

    @model_validator(mode="after")
    def valid_link(self):
        if self.task_id is not None and self.occurrence_date is not None:
            raise ValueError("Выполнение связано только с одним делом")
        if self.preset is not None and self.preset_id is not None:
            raise ValueError("Укажите новое действие или сохранённое")
        return self


class EventPatch(Versioned):
    occurred_on: Day | None = None
    allocations: list[Allocation] | None = None
    amount_minor: Money | None = None
    beneficiary: Beneficiary = None
    comment: Annotated[str, StringConstraints(max_length=2000)] | None = None


class Reaction(Input):
    kind: Literal["pleasant", "helped", "special"]


class TaskCreate(Input):
    preset_id: ID | None = None
    preset: PresetCreate | None = None
    due_date: Day | None = None
    assignee: ID | Literal["any"] = "any"
    note: Annotated[str, StringConstraints(max_length=1000)] = ""

    @model_validator(mode="after")
    def definition(self):
        if (self.preset_id is None) == (self.preset is None):
            raise ValueError("Выберите действие или опишите новое")
        return self


class TaskPatch(Versioned):
    due_date: Day | None = None
    assignee: ID | Literal["any"] | None = None
    note: Annotated[str, StringConstraints(max_length=1000)] | None = None


class StatusChange(Versioned):
    reason: Annotated[str, StringConstraints(max_length=1000)] | None = None


class Completion(EventCreate):
    expected_version: Version | None = None


class ShoppingCreate(Input):
    title: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)
    ]
    quantity: Annotated[str, StringConstraints(max_length=50)] = ""
    note: Annotated[str, StringConstraints(max_length=500)] = ""
    position: Annotated[int, Field(strict=True, ge=0, le=10000)] = 0


class ShoppingPatch(Versioned):
    title: (
        Annotated[
            str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)
        ]
        | None
    ) = None
    quantity: Annotated[str, StringConstraints(max_length=50)] | None = None
    note: Annotated[str, StringConstraints(max_length=500)] | None = None
    position: Annotated[int, Field(strict=True, ge=0, le=10000)] | None = None


class ActivitySeen(Input):
    through: datetime
