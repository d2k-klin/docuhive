"""One local wall-clock anchor per schedule. Run once after downtime."""

from calendar import monthrange
from datetime import UTC, datetime, timedelta
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, Field, NaiveDatetime

from docuhive.ai.http import fail
from docuhive.chat.models import Schedule


class ScheduleIn(BaseModel):
    analysis_id: int | None = Field(default=None, gt=0, le=2**63 - 1)
    label: str | None = Field(default=None, max_length=160)
    start_local: NaiveDatetime
    zone: str = Field(max_length=100)
    frequency: Literal["once", "daily", "weekly", "monthly"] = "once"

    def create(self, user_id: int) -> Schedule:
        label = (self.label or "").strip()
        if bool(self.analysis_id) == bool(label) or not label.isprintable():
            fail(422, "schedule_target", "Choose a report or enter a one-line reminder.")
        try:
            zone = ZoneInfo(self.zone)
            first = self.start_local.replace(tzinfo=zone).astimezone(UTC)
        except (ValueError, ZoneInfoNotFoundError, OverflowError):
            fail(422, "schedule_zone", "Choose a valid local date and time zone.")
        if first.astimezone(zone).replace(tzinfo=None) != self.start_local:
            fail(
                422, "schedule_gap", "That time is skipped by a clock change. Choose another time."
            )
        if first <= datetime.now(UTC) or first.year > 9998:
            fail(422, "schedule_time", "Choose a start time in the future.")
        return Schedule(
            user_id=user_id,
            analysis_id=self.analysis_id,
            label=label or None,
            start_local=self.start_local,
            zone=self.zone,
            frequency=self.frequency,
            next_at=first,
        )


def utc(at: datetime) -> datetime:
    # SQLite drops offsets. All stored instants are UTC.
    return at.astimezone(UTC) if at.tzinfo else at.replace(tzinfo=UTC)


def following(task: Schedule, now: datetime) -> datetime | None:
    if task.frequency == "once":
        return None
    zone = ZoneInfo(task.zone)
    anchor = task.start_local
    today = now.astimezone(zone).date()
    if task.frequency == "monthly":
        year, month = today.year, today.month
        while True:
            day = min(anchor.day, monthrange(year, month)[1])
            local = anchor.replace(year=year, month=month, day=day)
            at = local.replace(tzinfo=zone).astimezone(UTC)
            if at > now:
                return at
            year, month = year + month // 12, month % 12 + 1
    step = timedelta(days=7 if task.frequency == "weekly" else 1)
    local = anchor + ((today - anchor.date()) // step) * step
    while (at := local.replace(tzinfo=zone).astimezone(UTC)) <= now:
        local += step
    return at
