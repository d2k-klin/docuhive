"""query_facts: numbers come from SQL, never from the model (QA-03).

Money is grouped by currency and never summed across currencies.
"""

import re
from collections import defaultdict
from datetime import date
from decimal import Decimal
from typing import Literal

from sqlalchemy import case, func, select

from docuhive import auth, db
from docuhive.ai import coretables
from docuhive.contracts import CurrentUser, SearchFilters
from docuhive.index.filters import conditions

Agg = Literal["sum", "avg", "min", "max", "count", "list"]
GroupBy = Literal["month", "year", "correspondent", "category"] | None
MAX_ROWS = 200


def _group(by: GroupBy, row: dict) -> str | None:
    d: date | None = row["date"]
    if by == "month":
        return d.strftime("%Y-%m") if d else "unknown"
    if by == "year":
        return str(d.year) if d else "unknown"
    if by in ("correspondent", "category"):
        return row[by] or "unknown"
    return None


def _num(value: object, fact_type: str) -> Decimal | None:
    if value is None:
        return None
    d = Decimal(str(value))
    return d.quantize(Decimal("0.01")) if fact_type == "money" else d.normalize()


def invoice_reference(saved: str | None, heading: str | None) -> str | None:
    """Use a saved reference first, or one explicit, unambiguous invoice label."""
    values = (
        [saved.strip()]
        if saved
        else re.findall(
            r"(?im)^[ \t]*(?:vat\s+)?invoice[ \t]*(?:number|no\.?|#)[ \t]*:?[ \t]*"
            r"([a-z0-9][a-z0-9/_-]{3,})[ \t]*\r?$",
            heading or "",
        )
    )
    refs = {v.casefold() for v in values}
    if len(refs) != 1:
        return None
    ref = refs.pop()
    return ref if len(ref) >= 4 and re.search(r"\d", ref) else None


def booking_payment(content: str | None) -> tuple[str, str] | None:
    """Pair itinerary revisions only with one explicit booking and dated payment block."""
    if not content:
        return None
    # PDF page boundaries can be form feeds directly before the total.
    content = "\n".join(content.splitlines())
    codes = re.findall(
        r"(?im)^[ \t]*(?:your )?booking (?:code|reference)(?: for [^:\r\n]{1,60})?"
        r":[ \t]*([a-z0-9-]{5,20})[ \t]*\r?$",
        content,
    )
    payments = re.findall(
        r"(?im)^[ \t]*(total payment amount[^\n]{1,64}\n"
        r"[^\n]{0,64}\b\d{2}[./-]\d{2}[./-]\d{4}\b[^\n]{1,64})$",
        content,
    )
    if len(codes) != 1 or len(payments) != 1:
        return None
    return codes[0].upper(), " ".join(payments[0].casefold().split())


def query_facts(
    user: CurrentUser,
    scope: SearchFilters | None,
    field: str,
    agg: Agg = "sum",
    *,
    document_type: str | None = None,
    category: str | None = None,
    correspondent: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    group_by: GroupBy = None,
    expenses: bool = False,
    exclude_ids: set[str] | None = None,
) -> dict:
    f, d = coretables.table("doc_facts"), coretables.table("documents")
    c = coretables.table("correspondents")
    args = SearchFilters(
        document_types=[document_type] if document_type else [],
        categories=[category] if category else [],
        correspondents=[correspondent] if correspondent else [],
        date_from=date_from,
        date_to=date_to,
    )
    q = (
        select(
            d.c.id,
            d.c.title,
            d.c.document_date,
            d.c.category,
            c.c.name,
            f.c.type,
            f.c.value_text,
            f.c.value_num,
            f.c.currency,
        )
        .join(d, d.c.id == f.c.document_id)
        .join(c, c.c.id == d.c.correspondent_id, isouter=True)
        .where(
            f.c.field == field,
            d.c.status == "stored",
            auth.visible_docs(user),
            *conditions(scope),
            *conditions(args),
        )  # session scope AND tool arguments
        .order_by(d.c.document_date, d.c.id)
    )
    pair = field == "amount_total" and agg not in ("list", "count")
    if expenses:
        q = q.where(
            d.c.document_type.in_(("invoice", "receipt")),
            d.c.document_date.is_not(None),
            f.c.type == "money",
            f.c.value_num > 0,
            func.length(f.c.currency) == 3,
        )
    if pair:
        ref = f.alias("ref")
        q = q.outerjoin(ref, (ref.c.document_id == d.c.id) & (ref.c.field == "invoice_number"))
        q = q.add_columns(
            d.c.document_type,
            d.c.correspondent_id,
            ref.c.value_text.label("invoice_number"),
            func.substr(
                d.c.content, 1, case((d.c.document_type == "receipt", 16000), else_=2000)
            ).label("heading"),
        )
    with db.session() as s:
        rows = [
            {
                "document_id": r["id"],
                "title": r["title"],
                "date": r["document_date"],
                "category": r["category"],
                "correspondent": r["name"],
                "type": r["type"],
                "value": r["value_text"],
                "num": _num(r["value_num"], r["type"]),
                "currency": r["currency"],
                "kind": r["document_type"] if pair else None,
                "payment": (
                    r["correspondent_id"],
                    r["document_date"],
                    r["currency"],
                    r["value_num"],
                    r["invoice_number"],
                    payment,
                )
                if pair
                and r["document_type"] == "receipt"
                and r["correspondent_id"]
                and r["document_date"]
                and r["currency"]
                and r["value_num"]
                and (payment := booking_payment(r["heading"]))
                else None,
                "key": (r["correspondent_id"], reference, r["currency"], r["value_num"])
                if pair
                and r["correspondent_id"]
                and r["currency"]
                and r["value_num"]
                and (
                    reference := invoice_reference(r["invoice_number"], (r["heading"] or "")[:2000])
                )
                else None,
            }
            for r in s.execute(q).mappings()
        ]
    excluded = 0
    if exclude_ids:
        excluded = sum(r["document_id"] in exclude_ids for r in rows)
        rows = [r for r in rows if r["document_id"] not in exclude_ids]
    # Pair only within the visible result after all scope and privacy exclusions.
    invoices = {r["key"] for r in rows if r["kind"] == "invoice" and r["key"]}
    before = len(rows)
    rows = [r for r in rows if not (r["kind"] == "receipt" and r["key"] in invoices)]
    duplicates = before - len(rows)
    payments = set()
    unique = []
    for row in rows:
        if key := row["payment"]:
            if key in payments:
                continue
            payments.add(key)
        unique.append(row)
    revisions = len(rows) - len(unique)
    rows = unique
    buckets: dict[tuple[str | None, str | None], list[dict]] = defaultdict(list)
    for r in rows:
        buckets[(_group(group_by, r), r["currency"])].append(r)
    aggregates = []
    for (group, currency), rs in sorted(
        buckets.items(), key=lambda kv: (str(kv[0][0]), str(kv[0][1]))
    ):
        nums = [r["num"] for r in rs if r["num"] is not None]
        value: Decimal | int | None
        if agg == "count" or agg == "list":
            value = len(rs)
        elif not nums:
            value = None
        elif agg == "sum":
            value = sum(nums, Decimal(0))
        elif agg == "avg":
            value = (sum(nums, Decimal(0)) / len(nums)).quantize(Decimal("0.01"))
        else:
            value = min(nums) if agg == "min" else max(nums)
        aggregates.append(
            {
                "group": group,
                "currency": currency,
                "value": str(value) if isinstance(value, Decimal) else value,
                "count": len(rs),
            }
        )
    out_rows = [
        {
            "document_id": r["document_id"],
            "title": r["title"],
            "date": r["date"].isoformat() if r["date"] else None,
            "value": r["value"],
            "currency": r["currency"],
        }
        for r in rows[:MAX_ROWS]
    ]
    totals = ", ".join(
        f"{a['currency'] or ''} {a['value']}".strip()
        for a in aggregates
        if a["group"] is None and agg not in ("count", "list")
    )
    summary = f"{len(rows)} rows" + (f", {totals}" if totals else "")
    if duplicates:
        summary += f", {duplicates} matching receipts already counted as invoices"
    if revisions:
        summary += f", {revisions} repeated booking receipts excluded"
    if excluded:
        summary += f", {excluded} restricted documents not included"
    return {
        "field": field,
        "agg": agg,
        "rows": out_rows,
        "aggregates": aggregates,
        "row_count": len(rows),
        "truncated": len(rows) > MAX_ROWS,
        "excluded_restricted": excluded,
        "paired_receipts": duplicates,
        "repeated_bookings": revisions,
        "summary": summary,
    }
