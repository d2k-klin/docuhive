"""Local monthly reports. Leave requests with additional filters to the agent."""

import re
from datetime import date
from decimal import Decimal

from docuhive.agents.tools.facts import query_facts
from docuhive.contracts import CurrentUser, SearchFilters

_WORDS = set(
    "can you give me my our show list please a the all for of i want to see what are "
    "how much did spend expenses expesnses spending costs summary totals total summarized "
    "summarised surmised summarize summarise by per each month monthly broken down grouped "
    "from starting since january jan 1 1st this year date ytd until today in".split()
)


def monthly_range(question: str, today: date) -> tuple[date, date] | None:
    text = question.casefold()
    years = re.findall(r"\b(?:19|20)\d{2}\b", text)
    words = set(re.findall(r"\w+", text)) - set(years)
    if (
        len(years) > 1
        or words - _WORDS
        or not words & {"month", "monthly"}
        or not words & {"expenses", "expesnses", "spend", "spending", "costs"}
    ):
        return None
    year = int(years[0]) if years else today.year
    if year > today.year or (years and "this" in words and year != today.year):
        return None
    return date(year, 1, 1), min(today, date(year, 12, 31))


def monthly_answer(user: CurrentUser, scope: SearchFilters, start: date, end: date) -> list[dict]:
    result = query_facts(
        user, scope, "amount_total", date_from=start, date_to=end, group_by="month", expenses=True
    )
    lines = [
        f"Recorded invoice and receipt totals by document date, {start} through {end}.",
        "These figures do not confirm payment. Undated documents and missing totals are excluded. "
        "A missing month means there is no qualifying data.",
    ]
    if paired := result["paired_receipts"]:
        noun = "receipt" if paired == 1 else "receipts"
        lines.append(f"Excluded {paired} {noun} matching invoices already counted.")
    if revisions := result["repeated_bookings"]:
        noun = "receipt" if revisions == 1 else "receipts"
        lines.append(f"Excluded {revisions} revised booking {noun} for payments already counted.")
    if result["rows"]:
        table = ["| Month | Currency | Total | Sources |", "|---|---|---|---|"]
        for a in result["aggregates"]:
            sources = " ".join(
                f"[doc:{r['document_id']}]"
                for r in result["rows"]
                if r["date"][:7] == a["group"] and r["currency"] == a["currency"]
            )
            table.append(
                f"| {a['group']} | {a['currency']} | {Decimal(a['value']):,.2f} | {sources} |"
            )
        lines.append("\n".join(table))
        if result["truncated"]:
            lines.append(
                "Only the first 200 sources are shown. Narrow the date range to check each source."
            )
    else:
        lines.append("No qualifying totals were found in this scope.")
    text = "\n\n".join(lines)
    args = {
        "field": "amount_total",
        "agg": "sum",
        "group_by": "month",
        "date_from": str(start),
        "date_to": str(end),
    }
    step = {"name": "query_facts", "summary": result["summary"]}
    return [
        {"type": "tool_call", "name": "query_facts", "args": args},
        {"type": "tool_result", **step, "result": result},
        {"type": "token", "text": text},
        {
            "type": "done",
            "text": text,
            "ai_run_id": None,
            "local": True,
            "route": "local/lookup",
            "limited": result["truncated"],
            "tool_calls": [step],
        },
    ]
