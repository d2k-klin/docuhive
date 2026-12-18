"""SearchFilters -> SQL conditions on the documents table, shared by FTS and semantic search.

Tables come from `coretables.table` so the SQLite fakes in tests can swap them in. Within a
field the values are ORed (any of the tags, any of the categories); fields are ANDed.
"""

from sqlalchemy import ColumnElement, and_, exists, func, or_, select

from docuhive.ai import coretables
from docuhive.contracts import SearchFilters


def conditions(f: SearchFilters | None) -> list[ColumnElement[bool]]:
    if f is None:
        return []
    d = coretables.table("documents")
    out: list[ColumnElement[bool]] = []
    if f.missing == "tags":
        links = coretables.table("document_tags")
        out.append(~exists(select(links.c.tag_id).where(links.c.document_id == d.c.id)))
    elif f.missing:
        # A filing date may be used for sorting but never completes a document.
        gaps = {
            "date": d.c.document_date.is_(None),
            "correspondent": d.c.correspondent_id.is_(None),
            "category": func.nullif(func.trim(d.c.category), "").is_(None),
            "type": func.nullif(func.trim(d.c.document_type), "").is_(None),
        }
        out.append(or_(*gaps.values()) if f.missing == "essentials" else gaps[f.missing])
    if f.categories:  # a parent category includes its children
        out.append(
            or_(*[or_(d.c.category == c, d.c.category.like(f"{c}/%")) for c in f.categories])
        )
    if f.document_types:
        out.append(d.c.document_type.in_(f.document_types))
    if f.document_ids:
        out.append(d.c.id.in_(f.document_ids))
    effective_date = func.coalesce(d.c.document_date, func.date(d.c.added_at))
    if f.date_from:
        out.append(effective_date >= f.date_from)
    if f.date_to:
        out.append(effective_date <= f.date_to)
    if f.correspondents:
        c = coretables.table("correspondents")
        out.append(d.c.correspondent_id.in_(select(c.c.id).where(c.c.name.in_(f.correspondents))))
    if f.tags:
        t, dt = coretables.table("tags"), coretables.table("document_tags")
        out.append(
            exists(
                select(dt.c.tag_id)
                .join(t, t.c.id == dt.c.tag_id)
                .where(and_(dt.c.document_id == d.c.id, t.c.name.in_(f.tags)))
            )
        )
    if f.source_kinds:
        s = coretables.table("doc_sources")
        out.append(
            d.c.id.in_(
                select(s.c.document_id).where(s.c.kind.in_([k.value for k in f.source_kinds]))
            )
        )
    return out
