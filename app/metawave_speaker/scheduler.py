"""Time calculations for daily broadcasts in the configured local timezone."""

from datetime import datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

UTC = timezone.utc
ZONE = ZoneInfo("Europe/Zurich")
BROADCAST_TIMES = ("08:00", "10:00", "12:00", "14:00", "16:00")


def broadcasts(times: list[str], start: datetime, days: int = 3) -> list[datetime]:
    """Return UTC broadcast instants, skipping nonexistent local DST times.

    On the autumn clock change, the first occurrence of an ambiguous time is used.
    """
    if start.tzinfo is None or start.utcoffset() is None:
        raise ValueError("start must be timezone-aware")
    local_day = start.astimezone(ZONE).date()
    result = []
    for offset in range(days):
        day = local_day + timedelta(days=offset)
        for value in times:
            local = datetime.combine(day, time.fromisoformat(value), ZONE)
            instant = local.astimezone(UTC)
            if instant.astimezone(ZONE).replace(tzinfo=None) == local.replace(tzinfo=None):
                result.append(instant)
    return sorted(set(result))


def within_work_schedule(target: datetime, schedule: dict) -> bool:
    if not schedule["enabled"]:
        return True
    local = target.astimezone(ZONE)
    current = local.time().replace(tzinfo=None)
    start = time.fromisoformat(schedule["startTime"])
    end = time.fromisoformat(schedule["endTime"])
    if start < end:
        return local.isoweekday() in schedule["days"] and start <= current < end
    if current >= start:
        return local.isoweekday() in schedule["days"]
    if current < end:
        return (local - timedelta(days=1)).isoweekday() in schedule["days"]
    return False


def next_events(times: list[str], now: datetime, schedule: dict | None = None) -> tuple[datetime | None, datetime | None]:
    """Return the next preparation and broadcast in UTC."""
    now = now.astimezone(UTC)
    candidates = broadcasts(times, now, days=9)
    if schedule is not None:
        candidates = [target for target in candidates if within_work_schedule(target, schedule)]
    air = next((target for target in candidates if target > now), None)
    prepare = next((target - timedelta(hours=1) for target in candidates
                    if target - timedelta(hours=1) > now), None)
    return prepare, air
