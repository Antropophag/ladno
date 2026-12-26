"""An explicitly requested, repeatable month of fictional activity. Never production."""
from datetime import datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo
from sqlalchemy import delete, select
from .config import get_settings
from .models import (
    Audit, Category, Event, Favorite, Household, Idempotency, Occurrence,
    Preset, PresetDefinition, PresetRating, Reaction, Schedule, ShoppingItem,
    Task, User, WeightProposal,
)


def populate_month(db, moment=None):
    settings = get_settings()
    if not settings.demo_mode or settings.app_env == "production":
        raise ValueError("Only an explicitly enabled non-production demo may be refreshed")
    households = list(db.scalars(select(Household)))
    people = list(db.scalars(select(User).order_by(User.slot)))
    if len(households) != 1 or {u.login_normalized for u in people} != {"timofey", "polina"} or len(people) != 2:
        raise ValueError("Expected the isolated Timofey/Polina demo; nothing changed")
    h = households[0]
    if any(u.household_id != h.id for u in people):
        raise ValueError("Unexpected household membership")
    t = next(u for u in people if u.login_normalized == "timofey")
    p = next(u for u in people if u.login_normalized == "polina")
    moment = moment or datetime.now(timezone.utc)
    zone = ZoneInfo("Europe/Moscow")
    today = moment.astimezone(zone).date()
    start = today - timedelta(days=30)

    def at(day, hour=18, minute=0):
        return datetime.combine(day, time(hour, minute), zone).astimezone(timezone.utc)

    # Users, password hashes, sessions and invitations remain intact. Content is
    # replaced atomically, with FK-safe ordering; the guard above checks the DB.
    for model in (Reaction, Idempotency, Audit, Event, Occurrence, Task, Schedule,
                  Favorite, WeightProposal, PresetRating, PresetDefinition, Preset,
                  ShoppingItem, Category):
        db.execute(delete(model))
    h.name = "Демо · Тимофей и Полина"
    h.created_at = at(start, 9)
    t.reactions_seen_at = at(today - timedelta(days=1), 22, 30)
    p.reactions_seen_at = moment
    categories = {}
    for name, kind in [("Быт", "chore"), ("Организация", "organization"), ("Финансы", "finance")]:
        row = Category(household_id=h.id, name=name, kind=kind)
        db.add(row); db.flush(); categories[kind] = row
    # key, title, unit, category, weight, default actor (None means the recorder).
    specs = [
        ("dishes", "Помыть посуду", "один цикл", "chore", 2, None),
        ("trash", "Вынести мусор", "один вынос", "chore", 1, None),
        ("dinner", "Приготовить ужин", "один ужин", "chore", 4, None),
        ("laundry", "Постирать и развесить", "одна загрузка", "chore", 3, None),
        ("clean", "Убраться дома", "одна уборка", "chore", 5, "both"),
        ("plants", "Полить растения", "один полив", "chore", 1, None),
        ("breakfast", "Приготовить завтрак", "один завтрак", "chore", 2, None),
        ("groceries", "Купить продукты", "одна закупка", "organization", 3, None),
        ("plan", "Спланировать меню на неделю", "одна неделя", "organization", 3, None),
        ("master", "Договориться с мастером", "один визит", "organization", 3, None),
        ("bills", "Оплатить коммунальные услуги", "один месяц", "finance", 4, t.id),
        ("internet", "Оплатить интернет", "один месяц", "finance", 2, p.id),
        ("food", "Оплатить закупку продуктов", "одна закупка", "finance", 3, "both"),
        ("date", "Организовать свидание", "один вечер", "organization", 4, None),
        ("surprise", "Принести любимый десерт", "один сюрприз", "organization", None, None),
    ]
    presets = {}
    for index, (key, title, unit, kind, weight, actor) in enumerate(specs):
        allocations = "recorder" if actor is None else ({str(t.id): 5000, str(p.id): 5000} if actor == "both" else {str(actor): 10000})
        row = Preset(household_id=h.id, category_id=categories[kind].id, title=title,
                     unit=unit, description="Вымышленный сценарий: месяц совместных дел",
                     kind=kind, mode="extra" if key in ("date", "surprise") else "base",
                     is_saved=True, default_allocations=allocations,
                     active_agreed_weight=weight, agreement_version=1 if weight else 0,
                     created_by=t.id if index % 2 == 0 else p.id, created_at=at(start, 10))
        db.add(row); db.flush(); presets[key] = row
        db.add(PresetDefinition(preset_id=row.id, revision=1, title=title, unit=unit,
                               description=row.description, kind=kind, mode=row.mode, created_at=at(start, 10)))
        for user, score in [(t, min(5, (weight or 3) + index % 2)), (p, max(1, (weight or 4) - index % 2))]:
            db.add(PresetRating(preset_id=row.id, user_id=user.id, value=score, revision=1))
        if weight:
            db.add(WeightProposal(preset_id=row.id, target_revision=1, scope="future", value=weight,
                                  proposer_id=t.id, status="accepted", version=2, decided_by=p.id,
                                  created_at=at(start, 11), decided_at=at(start, 12)))
    db.flush()
    for user in (t, p):
        for index, key in enumerate(("dishes", "trash", "dinner", "laundry")):
            db.add(Favorite(preset_id=presets[key].id, user_id=user.id, position=index))

    events = []
    def add(key, day, actor, hour=19, amount=None, note="", shared=False, planned=False):
        preset = presets[key]
        stamp = at(day, hour)
        if day == today:
            stamp = min(stamp, moment - timedelta(minutes=65))
        task = None
        if planned:
            task = Task(household_id=h.id, preset_id=preset.id, due_date=day,
                        assignee="any" if shared else str(actor.id), status="done", version=2,
                        created_by=p.id if actor.id == t.id else t.id, note=note)
            db.add(task); db.flush()
        e = Event(household_id=h.id, preset_id=preset.id, definition_revision=1,
                  recorded_by=actor.id, occurred_on=day, title_snapshot=preset.title,
                  unit_snapshot=preset.unit, description_snapshot=preset.description,
                  category_name_snapshot=categories[preset.kind].name, category_id_snapshot=preset.category_id,
                  kind_snapshot=preset.kind, mode_snapshot=preset.mode,
                  agreed_weight=preset.active_agreed_weight, agreement_version=preset.agreement_version,
                  ratings_snapshot={str(u.id): db.scalar(select(PresetRating.value).where(PresetRating.preset_id == preset.id, PresetRating.user_id == u.id)) for u in (t, p)},
                  allocations={str(t.id): 5000, str(p.id): 5000} if shared else {str(actor.id): 10000},
                  amount_minor=amount, beneficiary="both" if preset.mode == "extra" else None,
                  comment=note, task_id=task.id if task else None, created_at=stamp, updated_at=stamp)
        db.add(e); db.flush()
        if task: task.completion_event_id = e.id
        db.add(Audit(household_id=h.id, actor_id=actor.id, entity_type="event", entity_id=e.id,
                     action="create", after={"title": preset.title}, created_at=stamp))
        events.append(e)
        return e

    # Timofey's two breaks leave an 11-day current streak and earlier history.
    for ago in range(30, 0, -1):
        day = today - timedelta(days=ago)
        if ago not in (20, 12):
            add("dishes" if ago % 2 else "trash", day, t, 21, planned=ago % 3 == 0)
            if ago % 3 == 0:
                add("dinner" if ago % 2 else "laundry", day, t, 19,
                    note="Ужин на двоих и на завтра" if ago % 2 else "Постельное бельё и полотенца", planned=True)
        add("breakfast" if ago % 2 else "dinner", day, p, 9 if ago % 2 else 19)
        if ago % 4 == 0: add("laundry", day, p, 17, planned=True)
        if ago % 7 == 2:
            add("clean", day, t, 15, note="Вместе: кухня, ванная и полы", shared=True, planned=True)
            add("groceries", day, p, 12, note="Закупка на неделю", planned=True)
            add("food", day, t, 12, amount=520000 + ago * 3700, shared=True)
        if ago % 7 == 4: add("plan", day, p, 20, planned=True)
    add("bills", today - timedelta(days=8), t, 14, amount=684350, note="Квартира: вода, отопление, электричество")
    add("internet", today - timedelta(days=15), p, 13, amount=85000)
    add("date", today - timedelta(days=5), t, 20, note="Прогулка и ужин без телефонов")
    add("surprise", today - timedelta(days=3), p, 18, note="Чизкейк к вечернему чаю")
    yesterday_dishes = next(e for e in reversed(events) if e.occurred_on == today - timedelta(days=1) and e.preset_id == presets['dishes'].id)
    yesterday_trash = add("trash", today - timedelta(days=1), t, 20, note="Забрал пакеты перед вечерней прогулкой")
    yesterday_dinner = add("dinner", today - timedelta(days=1), t, 19, note="Паста с грибами; осталось на обед", planned=True)
    for index, e in enumerate(events):
        if index % 3 == 0:
            sender = p if e.allocations.get(str(t.id), 0) else t
            db.add(Reaction(event_id=e.id, user_id=sender.id, kind=("pleasant", "helped", "special")[index % 5 % 3], updated_at=e.created_at + timedelta(minutes=35)))
    db.flush()
    # Three fresh reactions, all after yesterday's last visit, seen on login.
    for e, kind, minutes in [(yesterday_dinner, "special", 42), (yesterday_trash, "helped", 25), (yesterday_dishes, "pleasant", 8)]:
        r = db.scalar(select(Reaction).where(Reaction.event_id == e.id, Reaction.user_id == p.id))
        if not r:
            r = Reaction(event_id=e.id, user_id=p.id, kind=kind); db.add(r)
        r.kind = kind; r.updated_at = moment - timedelta(minutes=minutes)
    add("plants", today, p, 8, note="Полила растения на кухне и в гостиной")
    add("breakfast", today, p, 9, note="Овсянка и кофе. Твоя порция в холодильнике")
    for key, day, assignee, note in [
        ("dishes", today, t, "После завтрака"),
        ("dinner", today, t, "Рыба и овощи; продукты уже в списке"),
        ("groceries", today, t, "Забрать заказ после работы"),
        ("laundry", today + timedelta(days=1), p, "Светлое бельё"),
        ("master", today + timedelta(days=2), t, "Уточнить время доставки фильтра"),
        ("clean", today + timedelta(days=3), None, "Вместе, после завтрака"),
        ("date", None, None, "Выбрать фильм и вечер на этой неделе"),
    ]:
        db.add(Task(household_id=h.id, preset_id=presets[key].id, due_date=day,
                    assignee=str(assignee.id) if assignee else "any", created_by=p.id, note=note))
    db.add(Task(household_id=h.id, preset_id=presets['plants'].id, due_date=today - timedelta(days=4),
                assignee=str(t.id), created_by=p.id, status="skipped", skipped_reason="Земля ещё влажная", note="Перенесли полив"))
    # A usable future recurring item, without duplicating today's explicit plans.
    db.add(Schedule(preset_id=presets['plants'].id, rule_type="weekdays", weekdays=[(today.weekday() + 2) % 7],
                    start_date=today + timedelta(days=1), effective_from=today + timedelta(days=1)))
    for index, (title, quantity, note) in enumerate([
        ("Филе рыбы", "600 г", "На сегодняшний ужин"), ("Брокколи", "1 упаковка", "Можно замороженную"),
        ("Молоко", "2 л", "2,5%"), ("Кофе", "1 пачка", "Наш обычный"), ("Таблетки для посудомойки", "1 упаковка", "Осталось две"),
        ("Бананы", "6 шт.", ""), ("Йогурт", "4 шт.", "Без добавок"), ("Хлеб", "1 шт.", "Цельнозерновой"),
    ]):
        purchased = index >= 5
        db.add(ShoppingItem(household_id=h.id, title=title, quantity=quantity, note=note,
                            created_by=p.id if index % 2 else t.id, position=index,
                            purchased_at=min(at(today, 8), moment - timedelta(minutes=70)) if purchased else None,
                            purchased_by=p.id if purchased else None))
    db.add(WeightProposal(preset_id=presets['master'].id, target_revision=1, scope="future", value=4,
                          proposer_id=p.id, created_at=moment - timedelta(minutes=30), status="pending"))
    db.flush()
    return {"events": len(events), "days": 30, "today": today.isoformat(), "viewer": "timofey"}
