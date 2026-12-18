"""analyses.run {analysis_id, user}: run a saved analysis to completion and store the result."""

import asyncio
from datetime import UTC, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import select

from docuhive import db, jobs, notify
from docuhive.ai import coretables
from docuhive.ai.budgets import BudgetExceeded, next_month_start
from docuhive.chat import collect
from docuhive.chat.models import Analysis, Schedule
from docuhive.chat.schedules import following, utc
from docuhive.contracts import CurrentUser, SearchFilters
from docuhive.reminders.models import Reminder


@jobs.handler("analyses.run", queue="ai", timeout_s=900)
def run(payload: dict, ctx: Any) -> None:
    user = CurrentUser(**payload["user"])
    with db.session() as s:
        a = s.get(Analysis, payload["analysis_id"])
        if a is None or a.user_id != user.id:
            return
        prompt, scope, route = a.prompt, SearchFilters(**a.filters), a.route
    try:
        result = asyncio.run(collect(user, prompt, scope=scope, route=route))
    except BudgetExceeded as e:
        ctx.defer(next_month_start(), f"budget: {e}")
    except Exception as e:  # noqa: BLE001 - shown on the analysis page instead of a silent failure
        result = {
            "error": f"{type(e).__name__}: {e}",
            "markdown": "",
            "citations": [],
            "facts_rows": [],
            "ai_run_id": None,
        }
    with db.session() as s:
        a = s.get(Analysis, payload["analysis_id"])
        if a is not None:
            a.last_result, a.last_run_at = result, datetime.now(UTC)


@jobs.periodic("schedules.tick", every=timedelta(minutes=1), queue="default")
def tick(payload: dict, ctx: Any) -> None:
    dispatch(datetime.now(UTC))


def dispatch(now: datetime) -> None:
    users = coretables.table("users").c
    with db.session() as s:
        due = select(Schedule).where(Schedule.next_at <= now).order_by(Schedule.next_at).limit(100)
        for task in s.scalars(due.with_for_update(skip_locked=True)).all():
            owner = s.execute(
                select(users.id, users.username, users.role).where(users.id == task.user_id)
            ).first()
            if owner is None:
                s.delete(task)
                continue
            if task.analysis_id:
                user = CurrentUser.model_validate(owner, from_attributes=True)
                jobs.enqueue(
                    "analyses.run",
                    {"analysis_id": task.analysis_id, "user": user.model_dump()},
                    queue="ai",
                    dedupe_key=f"analysis:{task.analysis_id}",
                    in_session=s,
                )
            else:
                day = utc(task.next_at).astimezone(ZoneInfo(task.zone)).date()
                row = Reminder(
                    owner_id=owner.id,
                    label=task.label,
                    link="/reminders",
                    fact=f"personal-{task.id}-{day}",
                    due_on=day,
                    remind_on=day,
                    status="sent",
                    sent_at=now,
                )
                s.add(row)
                s.flush()
                jobs.enqueue("schedules.notify", {"reminder_id": row.id}, in_session=s)
            if next_at := following(task, now):
                task.next_at = next_at
            else:
                s.delete(task)


@jobs.handler("schedules.notify", queue="default")
def notify_personal(payload: dict, ctx: Any) -> None:
    with db.session() as s:
        row = s.get(Reminder, payload["reminder_id"])
        if not row or row.status != "sent" or row.owner_id is None or row.document_id is not None:
            return
        notice = notify.Notification(
            kind="reminder",
            user_id=row.owner_id,
            title=row.label,
            body=f"Personal reminder for {row.due_on}",
            url="/reminders",
        )
        key = f"personal:{row.id}"
    notify.send(notice, dedupe_key=key)
