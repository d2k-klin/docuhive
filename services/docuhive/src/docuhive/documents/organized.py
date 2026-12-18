"""Read-only organization over visible documents and their pending field suggestions."""

from collections import defaultdict
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel
from sqlalchemy import func, literal, select

from docuhive import auth, db, documents
from docuhive.ai.progress import pending_fields
from docuhive.contracts import CurrentUser
from docuhive.db.models import Correspondent, Document, DocumentTag, Tag
from docuhive.vault.backup import inventory


class Entry(BaseModel):
    id: str
    title: str
    issuer: str | None
    day: date
    upload_date: bool
    document_type: str | None
    tags: list[str]
    suggested: list[str]
    backed_up: bool | None
    excerpt: str = ""


class Collection(BaseModel):
    items: list[Entry]
    total: int
    months: list[str]
    issuers: list[str]
    tags: list[str]
    target: str | None
    verified_at: datetime | None


def organize(
    user: CurrentUser,
    *,
    kind: Literal["all", "invoices", "pdf"] = "all",
    group: Literal["issuer", "month"] = "issuer",
    month: str = "",
    issuer: str = "",
    tag: str = "",
    storage: Literal["all", "local", "backed_up"] = "all",
    offset: int = 0,
    limit: int = 50,
) -> Collection:
    index = inventory()
    visible = select(Document.id).where(auth.visible_docs(user), Document.status == "stored")
    if kind == "pdf":
        visible = visible.where(Document.mime == "application/pdf")
    tags: dict[str, list[str]] = defaultdict(list)
    entries = []
    with db.session() as session:
        pending = pending_fields(session, visible)
        for doc_id, name in session.execute(
            select(DocumentTag.document_id, Tag.name)
            .join(Tag, Tag.id == DocumentTag.tag_id)
            .where(DocumentTag.document_id.in_(visible))
            .order_by(Tag.name)
        ):
            tags[doc_id].append(name)
        for doc in session.execute(
            select(
                Document.id,
                Document.sha256,
                Document.manual_fields,
                Document.document_date,
                Document.added_at,
                Document.title,
                Document.document_type,
                Correspondent.name,
                (
                    func.substr(Document.content, 1, 3000) if kind == "invoices" else literal(None)
                ).label("heading"),
            )
            .outerjoin(Correspondent, Correspondent.id == Document.correspondent_id)
            .where(Document.id.in_(visible))
        ):
            hints = {
                k: v
                for k, v in pending.get(doc.id, {}).items()
                if k not in (doc.manual_fields or []) and v
            }
            used: list[str] = []
            doc_type = doc.document_type
            if not doc_type and isinstance(hints.get("document_type"), str):
                doc_type = hints["document_type"]
                used.append("document_type")
            sender = doc.name
            if not sender and isinstance(hints.get("correspondent"), str):
                sender = hints["correspondent"]
                used.append("correspondent")
            if (
                kind == "invoices"
                and doc_type != "invoice"
                and not (doc_type in (None, "receipt") and documents.invoice_heading(doc.heading))
            ):
                continue
            day = doc.document_date
            if not day and isinstance(hints.get("document_date"), str):
                try:
                    day = date.fromisoformat(hints["document_date"])
                    used.append("document_date")
                except ValueError:
                    pass
            labels = tags[doc.id]
            if not labels and isinstance(hints.get("tags"), list):
                labels = [t for t in hints["tags"] if isinstance(t, str) and t]
                if labels:
                    used.append("tags")
            title = doc.title
            if isinstance(hints.get("title"), str) and hints["title"] != title:
                title = hints["title"]
                used.append("title")
            entries.append(
                Entry(
                    id=doc.id,
                    title=title or "Untitled document",
                    issuer=sender,
                    day=day or doc.added_at.date(),
                    upload_date=day is None,
                    document_type=doc_type,
                    tags=labels,
                    suggested=used,
                    backed_up=index.covers(doc.id, doc.sha256) if index else None,
                )
            )
        matches = [
            e
            for e in entries
            if (not month or e.day.isoformat()[:7] == month)
            and (not issuer or e.issuer == issuer)
            and (not tag or tag in e.tags)
            and (storage == "all" or e.backed_up is (storage == "backed_up"))
        ]
        matches.sort(key=lambda e: (e.day, e.id), reverse=True)
        if group == "issuer":
            matches.sort(key=lambda e: (not e.issuer, (e.issuer or "").casefold()))
        page = matches[offset : offset + limit]
        # Read only one short passage per displayed result, never the full archive.
        passages: dict[str, str | None] = dict(
            session.execute(
                select(Document.id, func.substr(Document.content, 1, 700)).where(
                    Document.id.in_([e.id for e in page]), auth.visible_docs(user)
                )
            ).all()
        )
        for item in page:
            text = " ".join((passages.get(item.id) or "").split())
            item.excerpt = text[:180].rstrip() + ("…" if len(text) > 180 else "")
    return Collection(
        items=page,
        total=len(matches),
        months=sorted({e.day.isoformat()[:7] for e in entries}, reverse=True),
        issuers=sorted({e.issuer for e in entries if e.issuer}, key=str.casefold),
        tags=sorted({t for e in entries for t in e.tags}, key=str.casefold),
        target=index.target if index else None,
        verified_at=index.verified_at if index else None,
    )
