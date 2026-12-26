"""Personal progress derives from actual contribution, never the recorder or assignee."""
from datetime import timedelta


def progress(events, user_id, today, received):
    valid = [e for e in events if not e.deleted_at and e.occurred_on <= today]
    personal = [e for e in valid if e.allocations.get(str(user_id), 0) > 0]
    days = {e.occurred_on for e in personal}
    anchor = today if today in days else today - timedelta(days=1)
    streak = 0
    while anchor in days:
        streak += 1
        anchor -= timedelta(days=1)
    best = run = 0
    previous = None
    for day in sorted(days):
        run = run + 1 if previous and day == previous + timedelta(days=1) else 1
        best = max(best, run)
        previous = day
    total = len(personal)
    achievements = [
        ("first", "Первый шаг", "Выполнить первое дело", total, 1),
        ("ten", "Вошло в привычку", "Выполнить 10 дел", total, 10),
        ("fifty", "Многое сделано", "Выполнить 50 дел", total, 50),
        ("week", "Неделя в ритме", "7 дней подряд с выполненными делами", best, 7),
        ("thanks", "Забота замечена", "Получить 5 благодарностей", received, 5),
        ("team", "Наша команда", "50 выполненных дел на двоих", len(valid), 50),
    ]
    return {
        "streak": streak, "best_streak": best, "total": total,
        "today_done": today in days,
        "week": [{"date": (today - timedelta(days=i)).isoformat(), "done": today - timedelta(days=i) in days} for i in range(6, -1, -1)],
        "achievements": [{"id": key, "title": title, "description": description, "value": min(value, target), "target": target, "unlocked": value >= target} for key, title, description, value, target in achievements],
    }
