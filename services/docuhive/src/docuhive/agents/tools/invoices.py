"""Local answers for simple invoice lookups. Leave qualified questions to the Ask agent."""

import re
from datetime import date, timedelta

from sqlalchemy import func, or_, select

from docuhive import auth, db, documents
from docuhive.agents.tools.facts import query_facts
from docuhive.ai import coretables
from docuhive.ai.progress import pending_fields
from docuhive.contracts import CurrentUser, SearchFilters
from docuhive.index.filters import conditions

_DAY = re.compile(r"\b(today|yesterday|\d{4}-\d\d-\d\d|\d{1,2}\.\d{1,2}\.\d{4})\b")
# Don't turn a question about a named supplier, due dates or a payment history into
# a generic lookup. The general agent handles those, other languages and follow-ups.
_WORDS = set(
    "a an the my our invoice invoices bill bills from for dated on issued what s is are "
    "how much should i we do need to pay and who whom owe issuer amount total show me "
    "please find tell can you of it recipient which vendor company name supplier this".split()
)


def invoice_day(question: str, today: date) -> date | None:
    text = question.casefold()
    days = _DAY.findall(text)
    words = set(re.findall(r"\w+", _DAY.sub("", text)))
    if (
        len(days) != 1
        or not words.intersection({"invoice", "invoices", "bill", "bills"})
        or words - _WORDS
    ):
        return None
    day = days[0]
    if day in {"today", "yesterday"}:
        return today - timedelta(days=int(day == "yesterday"))
    try:
        if "." in day:
            return date(*map(int, reversed(day.split("."))))
        return date.fromisoformat(day)
    except ValueError:
        return None


def search_invoices(user: CurrentUser, scope: SearchFilters, day: date) -> list[str]:
    d = coretables.table("documents").c
    visible = select(d.id).where(
        auth.visible_docs(user),
        d.status == "stored",
        *conditions(scope),
        or_(d.document_date == day, d.document_date.is_(None)),
    )
    ids = []
    with db.session() as session:
        pending = pending_fields(session, visible)
        for row in session.execute(
            select(
                d.id,
                d.document_date,
                d.document_type,
                d.manual_fields,
                func.substr(d.content, 1, 3000).label("heading"),
            )
            .where(d.id.in_(visible))
            .order_by(d.id)
        ):
            hints = {
                k: v
                for k, v in pending.get(row.id, {}).items()
                if k not in (row.manual_fields or [])
            }
            if not row.document_date and hints.get("document_date") != day.isoformat():
                continue
            kind = row.document_type or hints.get("document_type")
            if kind == "invoice" or (
                kind in (None, "receipt") and documents.invoice_heading(row.heading)
            ):
                ids.append(row.id)
    return ids


def dated_answer(
    user: CurrentUser, scope: SearchFilters, day: date, masked: set[str]
) -> list[dict]:
    """Answer from a single matching document, never infer an outstanding balance."""
    ids = search_invoices(user, scope, day)
    if not ids or masked.intersection(ids):
        return []
    events: list[dict] = []

    def step(name: str, summary: str, result: dict, **args: str) -> None:
        events.extend(
            [
                {"type": "tool_call", "name": name, "args": args},
                {"type": "tool_result", "name": name, "summary": summary, "result": result},
            ]
        )

    step(
        "search_documents",
        f"{len(ids)} invoice matches on {day}",
        {"ids": ids[:5]},
        date_from=str(day),
        date_to=str(day),
    )
    if len(ids) > 1:
        sources = " ".join(f"[doc:{i}]" for i in ids[:5])
        text = f"Several invoices match {day}. Which issuer do you mean? {sources}"
    else:
        doc_id = ids[0]
        try:
            doc = documents.get_for_user(doc_id, user)
        except documents.NotFound:
            return []
        step("read_document", "Checked invoice date and issuer", {"id": doc_id}, document_id=doc_id)
        narrowed = scope.model_copy(update={"document_ids": ids})
        facts = query_facts(user, narrowed, "amount_total", "sum")
        step("query_facts", facts["summary"], facts, field="amount_total", agg="sum")
        merchant = doc.facts.get("merchant")
        issuer = doc.correspondent or (merchant.value if merchant else None)
        if issuer:
            # A user or model supplied the name. Never treat it as a citation or a link.
            issuer = " ".join(issuer.replace("[", "(").replace("]", ")").split())
        cite = f"[doc:{doc_id}]"
        when = f"dated {day}" if doc.document_date else f"with suggested date {day}"
        who = f" from {issuer}" if issuer else ""
        text = f"The invoice{who} {when}"
        total = facts["aggregates"][0] if facts["row_count"] == 1 else {}
        if total.get("value") is not None and total.get("currency"):
            text += f" totals {total['currency']} {total['value']}. {cite}"
        else:
            text += f" has no confirmed total with a currency. {cite}"
        if not issuer:
            text += f" I couldn't verify the issuer. {cite}"
        if doc.document_type == "receipt":
            text += f" It has an invoice heading but is filed as a receipt. {cite}"
        text += " Check the original payment instructions and whether you’ve already paid."
    return [
        *events,
        {"type": "token", "text": text},
        {
            "type": "done",
            "text": text,
            "ai_run_id": None,
            "local": True,
            "route": "local/lookup",
            "limited": False,
            "tool_calls": [
                {"name": e["name"], "summary": e["summary"]}
                for e in events
                if e["type"] == "tool_result"
            ],
        },
    ]
