"""Documents: list, detail, files, edit, bulk edit, trash, upload and quarantine retry.

Every query applies the one visibility rule (`auth.visible_docs`); changing a document is for
its owner only, and every change goes through `documents.apply_metadata`.
"""

from datetime import UTC, date, datetime, time, timedelta
from itertools import pairwise
from pathlib import Path
from typing import Annotated, Any, Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import func, select

from docuhive import auth, db, documents, taxonomy, vault
from docuhive.auth import current_user, require_admin
from docuhive.contracts import (
    ApplyResult,
    CurrentUser,
    DocumentView,
    MetadataPatch,
    MissingField,
    SearchFilters,
    SourceKind,
)
from docuhive.db.models import AuditLog, Correspondent, Document, DocumentTag, Job, Note, Tag
from docuhive.documents.holds import Held, check
from docuhive.documents.organized import Collection, organize
from docuhive.documents.year_review import YearReview, year_review
from docuhive.ingest.process import retry
from docuhive.vault.backup import inventory
from docuhive.vault.meta import queue, write_or_queue

from .views import DocumentPage, DocumentRow, document_page, problem

router = APIRouter(prefix="/api", tags=["documents"])
UserDependency = Annotated[CurrentUser, Depends(current_user)]
MAX_BULK = 500
INLINE_ORIGINALS = {"application/pdf", "image/jpeg", "image/png", "image/webp"}
CHUNK = 1 << 20


class Hold(BaseModel):
    id: int
    reason: str
    fields: list[str]
    until: date | None
    placed_by: str
    placed_at: datetime
    lifted_at: datetime | None
    lifted_by: str | None
    lift_reason: str | None


class DocumentDetail(DocumentView):
    quarantine_reason: str | None
    provenance: dict[str, Any]
    files: list[Literal["original", "archive", "thumb"]]
    holds: list[Hold] = []  # active ones: the document page shows a lock and why
    used_in: list[str] = []  # documents made from this one (a letter it was attached to)
    related_titles: dict[str, str] = {}  # titles of derived_from and used_in this user may see


class LiftHold(BaseModel):
    reason: str = Field(default="", max_length=500)  # checked after access, see lift_hold


class DocumentEdit(MetadataPatch):
    shared: bool | None = None


class EditResult(BaseModel):
    document: DocumentDetail
    result: ApplyResult
    undo_id: int | None


class BulkEdit(BaseModel):
    ids: list[str] = Field(min_length=1, max_length=MAX_BULK)
    patch: DocumentEdit


class BulkResult(BaseModel):
    updated: int
    skipped: list[str]  # not found, not owned, or locked by a hold

    undo_ids: dict[str, int] = {}


class UndoRequest(BaseModel):
    undo_ids: dict[str, int] = Field(min_length=1, max_length=MAX_BULK)


class HistoryEntry(BaseModel):
    undo_id: int | None = None
    at: datetime
    actor: str
    action: str
    before: dict | None
    after: dict | None


class PendingDocument(BaseModel):
    id: str
    title: str | None
    status: str
    quarantine_reason: str | None
    added_at: datetime


def owned(doc_id: str, user: CurrentUser) -> DocumentView:
    try:
        view = documents.get_for_user(doc_id, user)
    except documents.NotFound:
        view = None
    if view is None or view.owner_id != user.id:
        raise problem(404, "document_not_found", "Document not found.")
    return view


def detail(view: DocumentView, user: CurrentUser | None = None) -> DocumentDetail:
    from docuhive.db.models import DocSource
    from docuhive.documents import holds as held

    with db.session() as session:
        row = session.get(Document, view.id)
        assert row is not None
        reason, provenance, vault_path = row.quarantine_reason, row.ai_provenance, row.vault_path
        active = [
            Hold.model_validate(h, from_attributes=True) for h in held.active(session, view.id)
        ]
        used_in = (
            list(
                session.scalars(
                    select(DocSource.document_id)
                    .join(Document, Document.id == DocSource.document_id)
                    .where(DocSource.derived_from.contains([view.id]), auth.visible_docs(user))
                    .order_by(DocSource.document_id)
                )
            )
            # array containment is PostgreSQL's; the SQLite unit tests have no generated docs
            if user is not None and session.get_bind().dialect.name == "postgresql"
            else []
        )
        others = [*view.source.derived_from, *used_in]
        titles = (
            {
                doc_id: title or "Untitled document"
                for doc_id, title in session.execute(
                    select(Document.id, Document.title).where(
                        Document.id.in_(others), auth.visible_docs(user)
                    )
                )
            }
            if user is not None and others
            else {}
        )
    files: list[Literal["original", "archive", "thumb"]] = []
    if vault_path:
        folder = vault.root() / vault_path
        for kind in ("original", "archive", "thumb"):
            if file_path(folder, kind):
                files.append(kind)  # type: ignore[arg-type]
    return DocumentDetail(
        **view.model_dump(),
        quarantine_reason=reason,
        provenance=provenance or {},
        files=files,
        holds=active,
        used_in=used_in,
        related_titles=titles,
    )


def file_path(folder: Path, kind: str) -> Path | None:
    if kind == "original":
        return vault.original(folder)
    path = folder / ("archive.pdf" if kind == "archive" else "thumb.webp")
    return path if path.is_file() else None


def validate(patch: MetadataPatch, current_category: str | None = None) -> None:
    """Category and type ids are checked here; the documents service does not (contracts §2.5)."""
    vocab = taxonomy.load()
    if patch.category and patch.category not in {c.id for c in vocab.categories}:
        raise problem(422, "document_unknown_category", "That category does not exist.")
    if (
        patch.category
        and patch.category != current_category
        and patch.category not in {c.id for c in vocab.categories if c.enabled}
    ):
        raise problem(
            422,
            "document_disabled_category",
            "Choose an enabled category from your archive settings.",
        )
    if patch.document_type and patch.document_type not in {t.id for t in vocab.document_types}:
        raise problem(422, "document_unknown_type", "That document type does not exist.")


def edit(doc_id: str, body: DocumentEdit, user: CurrentUser) -> tuple[ApplyResult, int | None]:
    patch = MetadataPatch.model_validate(body.model_dump(exclude={"shared"}))
    try:
        return documents.edit_owned(doc_id, user, patch, shared=body.shared)
    except documents.NotFound as error:
        raise problem(404, "document_not_found", "Document not found.") from error
    except ValueError as error:
        raise problem(422, "document_invalid_value", str(error)) from error


def query_filters(
    category: Annotated[list[str], Query()] = [],  # noqa: B006
    document_type: Annotated[list[str], Query()] = [],  # noqa: B006
    correspondent: Annotated[list[str], Query()] = [],  # noqa: B006
    tag: Annotated[list[str], Query()] = [],  # noqa: B006
    source: Annotated[list[SourceKind], Query()] = [],  # noqa: B006
    date_from: date | None = None,
    date_to: date | None = None,
    missing: MissingField | None = None,
) -> SearchFilters:
    """The same filters for the document list and search, as repeatable query parameters."""
    return SearchFilters(
        missing=missing,
        categories=category,
        document_types=document_type,
        correspondents=correspondent,
        tags=tag,
        source_kinds=source,
        date_from=date_from,
        date_to=date_to,
    )


FiltersDependency = Annotated[SearchFilters, Depends(query_filters)]


@router.get("/documents", response_model=DocumentPage)
def list_documents(
    user: UserDependency,
    filters: FiltersDependency,
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0, le=100_000),
) -> DocumentPage:
    return document_page(user, filters, limit, offset)


@router.get("/documents/organized")
def organized_documents(
    user: UserDependency,
    kind: Literal["all", "invoices", "pdf"] = "all",
    group: Literal["issuer", "month"] = "issuer",
    storage: Literal["all", "local", "backed_up"] = "all",
    month: str = Query("", pattern=r"^(?:[0-9]{4}-(?:0[1-9]|1[0-2]))?$"),
    issuer: str = Query("", max_length=500),
    tag: str = Query("", max_length=500),
    offset: int = Query(0, ge=0, le=100_000),
    limit: int = Query(50, ge=1, le=200),
) -> Collection:
    return organize(
        user,
        kind=kind,
        group=group,
        storage=storage,
        month=month,
        issuer=issuer,
        tag=tag,
        offset=offset,
        limit=limit,
    )


class RecentDocument(BaseModel):
    id: str
    title: str | None
    correspondent: str | None
    added_at: datetime


class DailyAdditions(BaseModel):
    day: date
    count: int


class ArchiveOverview(BaseModel):
    stored: int
    processing: int
    quarantined: int
    daily: list[DailyAdditions]
    recent: list[RecentDocument]


@router.get("/documents/year-in-review")
def annual_review(
    user: UserDependency,
    year: int = Query(ge=1900, le=9998),
    timezone: str = Query("UTC", max_length=100),
) -> YearReview:
    try:
        zone = ZoneInfo(timezone)
    except (ValueError, ZoneInfoNotFoundError) as error:
        raise problem(422, "invalid_timezone", "Choose a valid time zone.") from error
    today = datetime.now(zone).date()
    if year > today.year:
        raise problem(422, "future_year", "Choose this year or an earlier one.")
    return year_review(user, year, zone, today)


class WorkStage(BaseModel):
    kind: str
    finished: int
    running: int
    queued: int
    waiting: int
    failed: int


class ArchiveActivity(BaseModel):
    stages: list[WorkStage]
    stored: int
    covered: int | None
    target: str | None
    verified_at: datetime | None


@router.get("/documents/activity")
def archive_activity(user: UserDependency) -> ArchiveActivity:
    """Expose counts, never payloads, notes, filenames or the worker's error text."""
    now = datetime.now(UTC)
    visible = auth.visible_docs(user)
    index = inventory()
    with db.session() as session:
        queued = Job.status == "pending"
        stages = [
            WorkStage.model_validate(row)
            for row in session.execute(
                select(
                    Job.kind,
                    func.count().filter(Job.status == "done").label("finished"),
                    func.count().filter(Job.status == "running").label("running"),
                    func.count().filter(queued, Job.run_after <= now).label("queued"),
                    func.count().filter(queued, Job.run_after > now).label("waiting"),
                    func.count().filter(Job.status == "dead").label("failed"),
                )
                .join(Document, Document.id == Job.payload["document_id"].as_string())
                .where(
                    visible,
                    Job.kind.in_(("ingest.process", "ai.classify", "ai.extract", "index.embed")),
                    (Job.finished_at >= now - timedelta(days=1))
                    | Job.status.in_(("running", "pending")),
                )
                .group_by(Job.kind)
                .order_by(Job.kind)
            ).mappings()
        ]
        stored = [visible, Document.status == "stored"]
        covered: int | None
        if index:
            total = covered = 0
            for doc_id, digest in session.execute(
                select(Document.id, Document.sha256).where(*stored)
            ):
                total += 1
                covered += int(index.covers(doc_id, digest))
        else:
            total = session.scalar(select(func.count(Document.id)).where(*stored)) or 0
            covered = None
    return ArchiveActivity(
        stages=stages,
        stored=total,
        covered=covered,
        target=index.target if index else None,
        verified_at=index.verified_at if index else None,
    )


@router.get("/documents/overview")
def archive_overview(
    user: UserDependency, timezone: str = Query("UTC", max_length=100)
) -> ArchiveOverview:
    """Visible archive activity and the owner's intake queue, independent of list limits."""
    try:
        zone = ZoneInfo(timezone)
    except (ValueError, ZoneInfoNotFoundError) as error:
        raise problem(422, "invalid_timezone", "Choose a valid time zone.") from error

    today = datetime.now(zone).date()
    first = today - timedelta(days=6)
    days = [first + timedelta(days=i) for i in range(8)]
    # Convert each midnight independently so a clock change can give a 23- or 25-hour day.
    edges = [datetime.combine(day, time.min, zone).astimezone(UTC) for day in days]
    stored = Document.status == "stored"
    own = Document.owner_id == user.id
    visible = auth.visible_docs(user)
    with db.session() as session:
        counts = session.execute(
            select(
                func.count().filter(stored),
                func.count().filter(own, Document.status.in_(["staged", "processing"])),
                func.count().filter(own, Document.status == "quarantined"),
                *(
                    func.count().filter(stored, Document.added_at >= start, Document.added_at < end)
                    for start, end in pairwise(edges)
                ),
            ).where(visible)
        ).one()
        recent = session.execute(
            select(Document.id, Document.title, Correspondent.name, Document.added_at)
            .outerjoin(Correspondent, Correspondent.id == Document.correspondent_id)
            .where(visible, stored)
            .order_by(Document.added_at.desc(), Document.id.desc())
            .limit(4)
        ).all()
    return ArchiveOverview(
        stored=counts[0],
        processing=counts[1],
        quarantined=counts[2],
        daily=[
            DailyAdditions(day=day, count=n) for day, n in zip(days[:-1], counts[3:], strict=True)
        ],
        recent=[
            RecentDocument(id=doc_id, title=title, correspondent=name, added_at=added)
            for doc_id, title, name, added in recent
        ],
    )


class SearchResult(BaseModel):
    note_match: bool
    document_id: str
    title: str | None
    snippet: str | None  # plain text; highlights marked with \u0002 ... \u0003
    score: float
    document_date: date | None
    correspondent: str | None
    category: str | None


@router.get("/search", response_model=list[SearchResult])
def search_documents(
    user: UserDependency,
    filters: FiltersDependency,
    q: str = Query(min_length=1, max_length=500),
    mode: Literal["fts", "hybrid"] = "hybrid",
    limit: int = Query(20, ge=1, le=50),
) -> list[SearchResult]:
    """Words and meaning, fused into one ranking; only documents you may open."""
    from docuhive import search
    from docuhive.search.fts import tsquery

    hits = search.hybrid(user, q, filters, limit, mode=mode)
    note_match = (
        select(Note.id)
        .where(
            Note.document_id == Document.id,
            func.to_tsvector(Document.fts_config, Note.body).op("@@")(tsquery(q)),
        )
        .exists()
    )
    with db.session() as session:
        rows = {
            r.id: r
            for r in session.execute(
                select(
                    Document.id,
                    Document.document_date,
                    Correspondent.name,
                    Document.category,
                    note_match.label("note_match"),
                )
                .outerjoin(Correspondent, Correspondent.id == Document.correspondent_id)
                .where(auth.visible_docs(user), Document.id.in_([h.document_id for h in hits]))
            )
        }
    return [
        SearchResult(
            document_id=h.document_id,
            title=h.title,
            snippet=h.snippet,
            score=h.score,
            document_date=rows[h.document_id].document_date,
            correspondent=rows[h.document_id].name,
            category=rows[h.document_id].category,
            note_match=rows[h.document_id].note_match,
        )
        for h in hits
        if h.document_id in rows
    ]


@router.get("/documents/pending", response_model=list[PendingDocument])
def pending(user: UserDependency) -> list[PendingDocument]:
    """The owner's documents still being read, and those in quarantine."""
    with db.session() as session:
        rows = session.scalars(
            select(Document)
            .where(
                Document.owner_id == user.id,
                Document.status != "stored",
                Document.deleted_at.is_(None),
            )
            .order_by(Document.added_at.desc())
            .limit(200)
        )
        return [
            PendingDocument(
                id=r.id,
                title=r.title,
                status=r.status,
                quarantine_reason=r.quarantine_reason,
                added_at=r.added_at,
            )
            for r in rows
        ]


@router.get("/documents/trash", response_model=list[DocumentRow])
def trash(user: UserDependency) -> list[DocumentRow]:
    with db.session() as session:
        rows = session.execute(
            select(
                Document.id,
                Document.title,
                Document.document_date,
                Document.category,
                Document.document_type,
                Correspondent.name,
                Document.added_at,
            )
            .outerjoin(Correspondent, Correspondent.id == Document.correspondent_id)
            .where(Document.owner_id == user.id, Document.deleted_at.is_not(None))
            .order_by(Document.deleted_at.desc())
            .limit(500)
        ).all()
        tags: dict[str, list[str]] = {}
        for doc_id, name in session.execute(
            select(DocumentTag.document_id, Tag.name)
            .join(Tag, Tag.id == DocumentTag.tag_id)
            .where(DocumentTag.document_id.in_([r[0] for r in rows]))
            .order_by(Tag.name)
        ):
            tags.setdefault(doc_id, []).append(name)
    return [
        DocumentRow(
            id=r[0],
            title=r[1],
            document_date=r[2],
            category=r[3],
            document_type=r[4],
            correspondent=r[5],
            tags=tags.get(r[0], []),
            added_at=r[6],
        )
        for r in rows
    ]


@router.post("/documents/bulk", response_model=BulkResult)
def bulk_edit(body: BulkEdit, user: UserDependency) -> BulkResult:
    validate(body.patch)
    # ponytail: synchronous up to 500 documents; a job per 50 when bulk edits get slow.
    result = BulkResult(updated=0, skipped=[])
    for doc_id in dict.fromkeys(body.ids):
        try:
            owned(doc_id, user)
            _, undo_id = edit(doc_id, body.patch, user)
        except (HTTPException, Held):
            result.skipped.append(doc_id)
            continue
        if undo_id:
            result.undo_ids[doc_id] = undo_id
        result.updated += 1
    return result


@router.post("/documents/undo", response_model=BulkResult)
def undo(body: UndoRequest, user: UserDependency) -> BulkResult:
    result = BulkResult(updated=0, skipped=[])
    for doc_id, undo_id in body.undo_ids.items():
        try:
            documents.edit_owned(doc_id, user, MetadataPatch(), undo_id=undo_id)
        except (documents.NotFound, documents.EditConflict, Held):
            result.skipped.append(doc_id)
        else:
            result.updated += 1
    return result


@router.get("/documents/{doc_id}", response_model=DocumentDetail)
def get_document(doc_id: str, user: UserDependency) -> DocumentDetail:
    try:
        return detail(documents.get_for_user(doc_id, user), user)
    except documents.NotFound as error:
        raise problem(404, "document_not_found", "Document not found.") from error


@router.get("/documents/{doc_id}/file")
def get_file(
    doc_id: str,
    user: UserDependency,
    kind: Literal["original", "archive", "thumb"] = "archive",
    download: bool = False,
) -> FileResponse:
    view = get_document(doc_id, user)
    with db.session() as session:
        vault_path = session.scalar(select(Document.vault_path).where(Document.id == doc_id))
    root = vault.root().resolve()
    path = file_path(root / vault_path, kind) if vault_path else None
    # A file in a linked folder stays there; vault.original only returns it from inside the
    # storage folder, never through a symbolic link.
    linked = (
        vault_path is not None and kind == "original" and (root / vault_path / vault.LINK).is_file()
    )
    if path is None or not (linked or path.resolve().is_relative_to(root)):
        raise problem(404, "document_file_missing", "This file is not in the vault.")
    name = Path(view.source.original_filename or "document").stem or "document"
    filename = {
        "original": f"{name}{path.suffix}",
        "archive": f"{name}.pdf",
        "thumb": f"{name}.webp",
    }[kind]
    # Originals can be HTML or email: opened inline they would run scripts on DocuHive's
    # origin. Only PDFs and plain images are shown; everything else downloads. (A CSP sandbox
    # would also stop Chrome's PDF viewer, which the preview relies on.)
    inline = not download and (kind != "original" or view.mime in INLINE_ORIGINALS)
    return FileResponse(
        path,
        filename=filename,
        content_disposition_type="inline" if inline else "attachment",
        headers={"Cache-Control": "private, max-age=300", "X-Content-Type-Options": "nosniff"},
    )


@router.get("/documents/{doc_id}/thumbnail")
def get_thumbnail(doc_id: str, user: UserDependency) -> FileResponse:
    return get_file(doc_id, user, kind="thumb")


@router.get("/documents/{doc_id}/history", response_model=list[HistoryEntry])
def history(doc_id: str, user: UserDependency) -> list[HistoryEntry]:
    view = get_document(doc_id, user)
    with db.session() as session:
        latest = documents.latest_edit(session, doc_id) if view.owner_id == user.id else None
        rows = session.scalars(
            select(AuditLog)
            .where(AuditLog.document_id == doc_id)
            .order_by(AuditLog.at.desc(), AuditLog.id.desc())
            .limit(200)
        )
        return [
            HistoryEntry(
                at=r.at,
                actor=r.actor,
                action=r.action,
                before=r.before,
                after=r.after,
                undo_id=r.id
                if r is latest and r.manual_before is not None and r.actor == f"user:{user.id}"
                else None,
            )
            for r in rows
        ]


def note_owner(doc_id: str, user: UserDependency) -> CurrentUser:
    # Refuse private paths before validating note text, including an empty request.
    with db.session() as session:
        if not session.scalar(
            select(Document.id).where(
                Document.id == doc_id, Document.owner_id == user.id, auth.visible_docs(user)
            )
        ):
            raise problem(404, "document_not_found", "Document not found.")
    return user


NoteOwner = Annotated[CurrentUser, Depends(note_owner)]


class NoteInput(BaseModel):
    body: str = Field(min_length=1, max_length=4000)


class NoteView(NoteInput):
    id: int
    created_at: datetime


@router.get("/documents/{doc_id}/notes")
def list_notes(doc_id: str, user: UserDependency) -> list[NoteView]:
    with db.session() as session:
        visible = select(Document.id).where(Document.id == doc_id, auth.visible_docs(user))
        if not session.scalar(visible):
            raise problem(404, "document_not_found", "Document not found.")
        rows = session.scalars(
            select(Note)
            .where(Note.document_id.in_(visible))
            .order_by(Note.created_at.desc(), Note.id.desc())
        )
        return [NoteView.model_validate(row, from_attributes=True) for row in rows]


def change_note(
    doc_id: str, user: CurrentUser, body: NoteInput | None, note_id: int | None = None
) -> None:
    with db.session() as session:
        doc = session.scalar(
            select(Document)
            .where(Document.id == doc_id, Document.owner_id == user.id, auth.visible_docs(user))
            .with_for_update()
        )
        if not doc:
            raise problem(404, "document_not_found", "Document not found.")
        check(session, doc_id, ["notes"])
        if body and (not body.body.strip() or "\x00" in body.body):
            raise problem(422, "note_invalid", "Enter some text for the note.")
        if note_id is None:
            if (session.scalar(select(func.count()).where(Note.document_id == doc_id)) or 0) >= 50:
                raise problem(
                    422, "note_limit", "This document already has 50 notes. Edit an existing note."
                )
            note = Note(document_id=doc_id, user_id=user.id)
            session.add(note)
            action = "note.added"
        else:
            match = session.scalar(
                select(Note).where(Note.id == note_id, Note.document_id == doc_id)
            )
            if not match:
                raise problem(404, "note_not_found", "Note not found.")
            note = match
            action = "note.edited" if body else "note.deleted"
        if body:
            note.body = body.body.strip()
        else:
            session.delete(note)
        doc.updated_at = datetime.now(UTC)
        session.add(AuditLog(actor=f"user:{user.id}", document_id=doc_id, action=action))
        session.flush()
        documents.refresh_tsv(session, doc_id)
        queue(session, doc_id)
    write_or_queue(doc_id)


@router.post("/documents/{doc_id}/notes", status_code=204)
def add_note(doc_id: str, user: NoteOwner, body: NoteInput) -> None:
    change_note(doc_id, user, body)


@router.patch("/documents/{doc_id}/notes/{note_id}", status_code=204)
def edit_note(doc_id: str, note_id: int, user: NoteOwner, body: NoteInput) -> None:
    change_note(doc_id, user, body, note_id)


@router.delete("/documents/{doc_id}/notes/{note_id}", status_code=204)
def remove_note(doc_id: str, note_id: int, user: UserDependency) -> None:
    change_note(doc_id, user, None, note_id)


@router.patch("/documents/{doc_id}", response_model=EditResult)
def edit_document(doc_id: str, body: DocumentEdit, user: UserDependency) -> EditResult:
    view = owned(doc_id, user)
    validate(body, current_category=view.category)
    result, undo_id = edit(doc_id, body, user)
    return EditResult(document=detail(documents.get(doc_id), user), result=result, undo_id=undo_id)


@router.get("/documents/{doc_id}/holds", response_model=list[Hold])
def list_holds(doc_id: str, user: UserDependency) -> list[Hold]:
    """Every hold, lifted ones included."""
    from docuhive.db.models import DocumentHold

    get_document(doc_id, user)
    with db.session() as session:
        rows = session.scalars(
            select(DocumentHold).where(DocumentHold.document_id == doc_id).order_by(DocumentHold.id)
        )
        return [Hold.model_validate(h, from_attributes=True) for h in rows]


@router.post("/documents/{doc_id}/holds/{hold_id}/lift", response_model=Hold)
def lift_hold(
    doc_id: str, hold_id: int, body: LiftHold, admin: Annotated[CurrentUser, Depends(require_admin)]
) -> Hold:
    """An administrator lifts one hold, with a reason that stays in the history."""
    from docuhive.documents import holds as held

    get_document(doc_id, admin)
    if len(body.reason.strip()) < 3:
        raise problem(422, "reason_required", "Say why the lock is lifted.")
    with db.session() as session:
        try:
            hold = held.lift(session, hold_id, lifted_by=f"user:{admin.id}", reason=body.reason)
        except LookupError as error:
            raise problem(
                404, "hold_not_found", "This hold does not exist or was lifted."
            ) from error
        if hold.document_id != doc_id:
            raise problem(404, "hold_not_found", "This hold does not exist or was lifted.")
        out = Hold.model_validate(hold, from_attributes=True)
    write_or_queue(doc_id)
    return out


@router.post("/documents/{doc_id}/trash", status_code=204)
def trash_document(doc_id: str, user: UserDependency) -> None:
    try:
        documents.set_trashed(doc_id, user, True)
    except documents.NotFound as error:
        raise problem(404, "document_not_found", "Document not found.") from error


@router.post("/documents/{doc_id}/restore", status_code=204)
def restore_document(doc_id: str, user: UserDependency) -> None:
    try:
        documents.set_trashed(doc_id, user, False)
    except documents.NotFound as error:
        raise problem(404, "document_not_found", "Document not found.") from error


@router.post("/documents/{doc_id}/retry", status_code=202)
def retry_document(doc_id: str, user: UserDependency) -> None:
    with db.session() as session:
        found = session.scalar(
            select(Document.id).where(
                Document.id == doc_id, Document.owner_id == user.id, auth.visible_docs(user)
            )
        )
    if found is None or not retry(doc_id):
        raise problem(404, "document_not_quarantined", "This document is not in quarantine.")
