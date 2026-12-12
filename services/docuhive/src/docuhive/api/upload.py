"""Bounded multipart intake for browser capture and scoped personal tokens."""

import hmac
import os
import tempfile
from pathlib import Path
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, ValidationError
from sqlalchemy import select
from starlette.datastructures import UploadFile
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from docuhive import db, documents, ingest, vault
from docuhive.auth import scope
from docuhive.config.settings import get_settings
from docuhive.contracts import (
    CurrentUser,
    IngestRequest,
    IngestResult,
    MetadataPatch,
    SourceInfo,
    SourceKind,
)
from docuhive.db.models import Document
from docuhive.vault.health import original_sha256

from .documents import validate

router = APIRouter(tags=["documents"])


class UploadLimitMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        total = 0

        async def bounded_receive() -> Message:
            nonlocal total
            message = await receive()
            total += len(message.get("body", b""))
            # Bound multipart framing as well as files, including chunked requests.
            limit = get_settings().max_upload_mb * 1024 * 1024 + 1024 * 1024
            if scope["path"] == "/api/upload/mobile":
                limit = min(limit, 51 * 1024 * 1024)
            if scope["path"] == "/api/upload/mobile/status":
                limit = 2048
            if total > limit:
                raise ingest.TooLarge()
            return message

        limited = scope["type"] == "http" and scope["path"] in {
            "/api/upload",
            "/api/upload/mobile",
            "/api/upload/mobile/status",
        }
        await self.app(scope, bounded_receive if limited else receive, send)


def device_of(agent: str) -> str | None:
    """A short, readable name for the sender's device: never the full user agent."""
    system = next(
        (
            name
            for key, name in (
                ("iPhone", "iPhone"),
                ("iPad", "iPad"),
                ("Android", "Android"),
                ("Windows", "Windows"),
                ("Macintosh", "Mac"),
                ("CrOS", "Chromebook"),
                ("Linux", "Linux"),
            )
            if key in agent
        ),
        None,
    )
    browser = next(
        (
            name
            for key, name in (
                ("Edg/", "Edge"),
                ("Firefox/", "Firefox"),
                ("Chrome/", "Chrome"),
                ("CriOS/", "Chrome"),
                ("Safari/", "Safari"),
            )
            if key in agent
        ),
        None,
    )
    if system is None and browser is None:
        return "Script or app" if agent else None
    return " · ".join(p for p in (system, browser) if p)


@router.post(
    "/api/upload",
    response_model=IngestResult,
    status_code=202,
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {
                "multipart/form-data": {
                    "schema": {
                        "type": "object",
                        "required": ["files"],
                        "properties": {
                            "files": {
                                "type": "array",
                                "maxItems": 50,
                                "items": {"type": "string", "format": "binary"},
                            }
                        },
                    }
                }
            },
        }
    },
)
async def upload(
    request: Request,
    user: Annotated[CurrentUser, Depends(scope("upload"))],
    combine: bool = False,
    source: Literal["upload", "mobile", "api"] = "upload",
    shared: bool = True,
    expected_owner_id: int | None = None,
    category: str | None = None,
    tags: Annotated[list[str], Query()] = [],  # noqa: B006
) -> IngestResult:
    # Set at upload time, these are the user's choices and locked against the AI (DOC-08).
    patch = MetadataPatch(category=category or None, tags_add=[t for t in tags if t.strip()])
    validate(patch)
    if expected_owner_id is not None and expected_owner_id != user.id:
        raise HTTPException(403, "Sign in to the account that saved this capture.")
    return await _receive(request, user, combine, source, shared, patch)


async def _receive(
    request: Request,
    user: CurrentUser,
    combine: bool,
    source: Literal["upload", "mobile", "api"],
    shared: bool,
    patch: MetadataPatch,
    *,
    mobile: bool = False,
) -> IngestResult:
    limit = get_settings().max_upload_mb * 1024 * 1024
    if mobile:
        limit = min(limit, 50 * 1024 * 1024)
    paths: list[Path] = []
    try:
        async with request.form(
            max_files=20 if mobile else 50,
            max_fields=4,
            max_part_size=8192 if mobile else 1024 * 1024,
        ) as form:
            files = form.getlist("files")
            if not files or any(not isinstance(f, UploadFile) for f in files):
                raise HTTPException(422, "Choose at least one file to upload.")
            if mobile:
                raw = form.get("metadata", "{}")
                if not isinstance(raw, str):
                    raise HTTPException(422, "Invalid capture metadata")
                try:
                    details = CaptureMetadata.model_validate_json(raw)
                except ValidationError:
                    raise HTTPException(422, "Check title, category and tags.") from None
                patch = MetadataPatch(
                    title=details.title or None,
                    category=details.category or None,
                    tags_add=list(dict.fromkeys(details.tags)),
                )
                validate(patch)
                combine = len(files) > 1
            incoming = ingest.incoming_dir()
            total = 0
            for file in files:
                assert isinstance(file, UploadFile)
                # Keep only the suffix; filenames must never control server paths.
                suffix = Path(file.filename or "upload").suffix[:16]
                with tempfile.NamedTemporaryFile(dir=incoming, suffix=suffix, delete=False) as out:
                    paths.append(Path(out.name))
                    while block := await file.read(1024 * 1024):
                        if (
                            mobile
                            and out.tell() == 0
                            and not (
                                block.startswith(b"\xff\xd8\xff")
                                or (not combine and block.startswith(b"%PDF-"))
                            )
                        ):
                            raise ingest.UnsupportedType()
                        total += len(block)
                        if total > limit:
                            raise ingest.TooLarge()
                        out.write(block)
                    out.flush()
                    os.fsync(out.fileno())
            kind = SourceKind.api if request.state.token_scopes is not None else SourceKind(source)
            first = files[0]
            assert isinstance(first, UploadFile)
            req = IngestRequest(
                owner_id=user.id,
                source=SourceInfo(
                    kind=kind,
                    original_filename=(first.filename or "upload")
                    .replace("\\", "/")
                    .rsplit("/", 1)[-1],
                    uploaded_by=user.username,
                    device=device_of(request.headers.get("user-agent", "")),
                ),
                combine=combine,
                shared=shared,
            )
            # Conversion, validation, dedupe and analysis belong to the shared pipeline.
            from starlette.concurrency import run_in_threadpool

            result = await run_in_threadpool(ingest.submit, paths, req)
    except ingest.TooLarge:
        raise HTTPException(
            413, {"code": "too_large", "message": "Choose smaller files.", "details": {}}
        ) from None
    except ingest.IngestRejected:
        raise HTTPException(
            415,
            {"code": "unsupported_type", "message": "Choose a supported file type.", "details": {}},
        ) from None
    finally:
        for path in paths:
            path.unlink(missing_ok=True)
    if result.status == "staged" and (patch.title or patch.category or patch.tags_add):
        documents.apply_metadata(result.document_id, patch, actor=f"user:{user.id}")
    return result


class CaptureMetadata(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    title: str = Field(default="", max_length=120)
    category: str = Field(default="", max_length=120)
    tags: list[Annotated[str, StringConstraints(min_length=1, max_length=64)]] = Field(
        default_factory=list, max_length=20
    )


class ReceiptCheck(BaseModel):
    model_config = ConfigDict(extra="forbid")

    document_id: str = Field(pattern=r"^[0-9A-HJKMNP-TV-Z]{26}$")
    status: Literal["staged", "duplicate"]
    proof: str = Field(pattern=r"^[a-f0-9]{64}$")


class CaptureReceipt(ReceiptCheck):
    sha256: str
    state: Literal["staged", "processing", "stored", "quarantined", "trash", "linked", "unverified"]


def _mobile_key(request: Request) -> bytes:
    if request.state.token_scopes != {"upload"} or request.state.token_id is None:
        raise HTTPException(403, "Use a dedicated upload token.")
    secret = get_settings().secret_key
    if not secret or len(secret.get_secret_value().encode()) < 32:
        raise HTTPException(503, "Configure the server secret before pairing.")
    return secret.get_secret_value().encode()


def _receipt(
    request: Request, user: CurrentUser, result: IngestResult | ReceiptCheck
) -> CaptureReceipt:
    key = _mobile_key(request)
    with db.session() as session:
        row = session.execute(
            select(
                Document.status, Document.sha256, Document.deleted_at, Document.vault_path
            ).where(Document.id == result.document_id, Document.owner_id == user.id)
        ).one_or_none()
    if row is None:
        raise HTTPException(404, "Receipt unavailable.")
    payload = (
        f"capture-v1:{user.id}:{request.state.token_id}:{result.document_id}:"
        f"{result.status}:{row.sha256}"
    ).encode()
    proof = hmac.digest(key, payload, "sha256").hex()
    if isinstance(result, ReceiptCheck) and not hmac.compare_digest(result.proof, proof):
        raise HTTPException(404, "Receipt unavailable.")
    state = "trash" if row.deleted_at is not None else row.status
    if state == "stored":
        state = "unverified"
        try:
            if row.vault_path and vault.check().ok:
                folder = vault.root() / row.vault_path
                original = vault.original(folder)
                if (folder / vault.LINK).exists():
                    state = "linked"
                elif (
                    original
                    and (folder / "archive.pdf").is_file()
                    and (folder / "archive.pdf").stat().st_size
                    and original_sha256(original, folder) == row.sha256
                ):
                    # Re-check after slow network storage I/O in case this was trashed.
                    with db.session() as session:
                        if session.scalar(
                            select(Document.id).where(
                                Document.id == result.document_id,
                                Document.owner_id == user.id,
                                Document.status == "stored",
                                Document.sha256 == row.sha256,
                                Document.deleted_at.is_(None),
                            )
                        ):
                            state = "stored"
        except (OSError, vault.VaultUnavailable):
            state = "unverified"
    return CaptureReceipt(
        document_id=result.document_id,
        status=result.status,
        proof=proof,
        sha256=row.sha256,
        state=state,
    )


@router.post(
    "/api/upload/mobile",
    status_code=202,
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {
                "multipart/form-data": {
                    "schema": {
                        "type": "object",
                        "required": ["files"],
                        "properties": {
                            "files": {
                                "type": "array",
                                "minItems": 1,
                                "maxItems": 20,
                                "items": {"type": "string", "format": "binary"},
                            },
                            "metadata": {
                                "type": "string",
                                "description": "JSON with optional title, category ID and tags.",
                            },
                        },
                    }
                }
            },
        }
    },
)
async def capture_upload(
    request: Request, user: Annotated[CurrentUser, Depends(scope("upload"))]
) -> CaptureReceipt:
    from starlette.concurrency import run_in_threadpool

    _mobile_key(request)
    result = await _receive(request, user, False, "api", False, MetadataPatch(), mobile=True)
    return await run_in_threadpool(_receipt, request, user, result)


@router.post("/api/upload/mobile/status", status_code=202)
def capture_status(
    request: Request, user: Annotated[CurrentUser, Depends(scope("upload"))], body: ReceiptCheck
) -> CaptureReceipt:
    return _receipt(request, user, body)
