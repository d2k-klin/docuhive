"""The real pipeline on PostgreSQL: Gotenberg conversion, Tesseract OCR, vault, search vector.

Synthetic files only. Needs `make test-integration` (PostgreSQL and Gotenberg) and Tesseract
with the German and English language data on the host.
"""

import json
import logging
import os
import shutil

import pikepdf
import pytest
from docuhive import config, db, documents, ingest, vault
from docuhive.auth import create_user
from docuhive.contracts import IngestRequest, MetadataPatch, SourceInfo, SourceKind
from docuhive.db.models import Document
from docuhive.ingest import process as pipeline
from docuhive.jobs import JobContext
from PIL import Image, ImageDraw, ImageFont
from sqlalchemy import select, text

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(not shutil.which("tesseract"), reason="Tesseract is not installed"),
]


@pytest.fixture
def owner(postgres, monkeypatch):
    monkeypatch.setenv(
        "DOCUHIVE_GOTENBERG_URL",
        os.environ.get("DOCUHIVE_TEST_GOTENBERG_URL", "http://127.0.0.1:53001"),
    )
    # Synthetic text is English; the host may lack German data (production images ship both).
    monkeypatch.setenv("DOCUHIVE_OCR_LANGUAGES", "eng")
    config.reload()
    vault._probed.clear()
    vault.init()
    return create_user("qa-core", "synthetic qa password 2026")


def ingest_file(owner: int, name: str, data: bytes) -> str:
    path = ingest.incoming_dir() / name
    path.write_bytes(data)
    result = ingest.submit(
        [path],
        IngestRequest(
            owner_id=owner, source=SourceInfo(kind=SourceKind.upload, original_filename=name)
        ),
    )
    pipeline.process({"document_id": result.document_id}, JobContext(1, 1, logging.getLogger("t")))
    return result.document_id


def row(doc_id: str) -> tuple[str, str | None, int | None]:
    with db.session() as session:
        doc = session.get(Document, doc_id)
        assert doc is not None
        return doc.status, doc.quarantine_reason, doc.pages


@pytest.mark.req("ING-01", "STO-01", "STO-02")
def test_text_file_is_converted_stored_and_searchable(owner):
    doc_id = ingest_file(owner, "synthetic-note.txt", b"Synthetic electricity invoice 84.20 EUR")
    assert row(doc_id) == ("stored", None, 1)
    assert "84.20 EUR" in documents.get_content(doc_id)
    folder = next(vault.root().glob(f"*/{doc_id}"))
    with pikepdf.open(folder / "archive.pdf") as pdf:
        assert len(pdf.pages) == 1
    assert (folder / "original.txt").read_bytes() == b"Synthetic electricity invoice 84.20 EUR"
    assert json.loads((folder / "meta.json").read_text())["title"] == "synthetic-note"

    documents.apply_metadata(
        doc_id, MetadataPatch(correspondent="Stadtwerke Muster"), actor="system"
    )
    with db.session() as session:
        hits = session.scalars(
            text(
                "SELECT id FROM documents WHERE content_tsv @@ "
                "to_tsquery('dh_simple', 'stadtwerke & electricity')"
            )
        ).all()
    assert hits == [doc_id]

    documents.apply_metadata(
        doc_id, MetadataPatch(clear_fields=["correspondent"]), actor=f"user:{owner}"
    )
    assert documents.get(doc_id).correspondent is None
    assert "correspondent" in documents.get(doc_id).manual_fields
    assert json.loads((folder / "meta.json").read_text())["correspondent"] is None


@pytest.mark.req("ING-03")
def test_photo_is_read_by_ocr(owner, tmp_path):
    image = Image.new("RGB", (1600, 400), "white")
    font = ImageFont.load_default(size=96)
    ImageDraw.Draw(image).text((60, 140), "INVOICE 2026", fill="black", font=font)
    path = tmp_path / "scan.png"
    image.save(path, dpi=(300, 300))
    doc_id = ingest_file(owner, "scan.png", path.read_bytes())
    assert row(doc_id)[0] == "stored"
    assert "INVOICE" in documents.get_content(doc_id).upper()


@pytest.mark.req("ING-04")
def test_encrypted_pdf_is_quarantined_with_its_input_kept(owner, tmp_path):
    path = tmp_path / "locked.pdf"
    with pikepdf.new() as pdf:
        pdf.add_blank_page()
        pdf.save(path, encryption=pikepdf.Encryption(owner="synthetic", user="synthetic"))
    doc_id = ingest_file(owner, "locked.pdf", path.read_bytes())
    assert row(doc_id)[:2] == ("quarantined", "encrypted")
    assert (ingest.staging_dir() / doc_id / "input-0.pdf").exists()
    with db.session() as session:
        assert session.scalar(select(Document.vault_path).where(Document.id == doc_id)) is None


@pytest.mark.req("STO-03")
def test_database_rebuilt_from_vault_matches_and_is_searchable(owner):
    from docuhive.api.documents import NoteInput, add_note, list_notes
    from docuhive.contracts import CurrentUser, FactValue
    from docuhive.vault import rebuild

    doc_id = ingest_file(owner, "synthetic-bill.txt", b"Synthetic water bill 42.10 EUR")
    documents.apply_metadata(
        doc_id,
        MetadataPatch(
            title="Water bill",
            correspondent="Stadtwerke Muster",
            tags_add=["property"],
            facts={"amount": FactValue(type="money", value="42.10", currency="EUR")},
        ),
        actor=f"user:{owner}",
    )
    me = CurrentUser(id=owner, username="qa-core", role="member")
    add_note(doc_id, me, NoteInput(body="Rainwater collection"))
    before = documents.get(doc_id)
    with db.session() as session:
        session.execute(
            text(
                "TRUNCATE document_tags, doc_facts, doc_sources, notes, duplicate_pairs, "
                "documents, tags, correspondents CASCADE"
            )
        )
    report = rebuild.rebuild()
    assert (report.documents, report.created, report.errors) == (1, 1, [])
    after = documents.get(doc_id)
    assert [n.body for n in list_notes(doc_id, me)] == ["Rainwater collection"]
    assert after.model_dump(exclude={"added_at"}) == before.model_dump(exclude={"added_at"})
    assert after.added_at == before.added_at
    assert "42.10 EUR" in documents.get_content(doc_id)
    with db.session() as session:
        hits = session.scalars(
            text(
                "SELECT id FROM documents WHERE content_tsv @@ "
                "to_tsquery('dh_simple', 'stadtwerke & water & rainwater')"
            )
        ).all()
    assert hits == [doc_id]


@pytest.mark.req("SRCH-01", "AUTH-03")
def test_search_finds_stored_text_only_for_people_who_may_see_it(owner):
    from docuhive.api.documents import search_documents
    from docuhive.contracts import CurrentUser, SearchFilters

    doc_id = ingest_file(
        owner, "synthetic-gas.txt", b"Synthetic gas invoice from Stadtwerke Muster"
    )
    documents.apply_metadata(doc_id, MetadataPatch(category="utilities/gas"), actor="system")
    me = CurrentUser(id=owner, username="qa-core", role="member")
    [hit] = search_documents(me, SearchFilters(), q="stadtwerke gas", limit=5)
    assert hit.document_id == doc_id and hit.category == "utilities/gas"
    assert "\u0002" in (hit.snippet or "")
    with db.session() as session:
        session.get(Document, doc_id).shared = False
    other = create_user("qa-other", "synthetic qa password 2026")
    stranger = CurrentUser(id=other, username="qa-other", role="admin")
    assert search_documents(stranger, SearchFilters(), q="stadtwerke gas", limit=5) == []


def test_mobile_two_pages_verified_after_real_ocr(owner, tmp_path, monkeypatch):
    """Native multipart protocol through authentication, PostgreSQL, OCR and vault verification."""
    import hashlib

    from docuhive.api.app import create_app
    from fastapi.testclient import TestClient

    from .test_auth_integration import CSRF

    monkeypatch.setenv("DOCUHIVE_SECRET_KEY", "synthetic-test-signing-secret-for-receipts")
    config.reload()
    monkeypatch.setattr("docuhive.api.app.start_intelligence", lambda: None)
    pages = []
    hashes = []
    for page in (1, 2):
        image = Image.new("RGB", (1600, 600), "white")
        ImageDraw.Draw(image).text(
            (60, 140), f"INVOICE PAGE {page}", fill="black", font=ImageFont.load_default(size=96)
        )
        path = tmp_path / f"page-{page}.jpg"
        image.save(path, dpi=(300, 300))
        data = path.read_bytes()
        hashes.append(hashlib.sha256(data).hexdigest())
        pages.append(("files", (path.name, data, "image/jpeg")))
    with TestClient(create_app(), base_url="https://testserver") as client:
        assert client.post(
            "/api/auth/login",
            json={"username": "qa-core", "password": "synthetic qa password 2026"},
            headers=CSRF,
        ).is_success
        token = client.post(
            "/api/tokens", json={"name": "phone", "scopes": ["upload"]}, headers=CSRF
        ).json()["token"]
        headers = {"Authorization": f"Bearer {token}"}
        url = "/api/upload/mobile"
        result = client.post(url, files=pages, headers=headers).json()
        assert result["state"] == "staged"
        doc_id = result["document_id"]
        pipeline.process({"document_id": doc_id}, JobContext(1, 1, logging.getLogger("mobile")))
        receipt = {key: result[key] for key in ("document_id", "proof", "status")}
        verified = client.post(url + "/status", json=receipt, headers=headers).json()
        assert verified["state"] == "stored"
        assert verified["sha256"] == hashlib.sha256("".join(hashes).encode()).hexdigest()
        assert row(doc_id) == ("stored", None, 2)
        assert "INVOICE" in documents.get_content(doc_id).upper()
        duplicate = client.post(url, files=pages, headers=headers).json()
        assert duplicate["status"] == "duplicate" and duplicate["state"] == "stored"
        assert duplicate["document_id"] == doc_id


@pytest.mark.req("STO-05")
def test_offline_intake_survives_worker_restart(owner):
    """Run each claim in a fresh process against the same staging tree and PostgreSQL queue."""
    import subprocess
    import sys
    from datetime import UTC, datetime

    from docuhive.db.models import Job

    def worker_once():
        subprocess.run(
            [
                sys.executable,
                "-c",
                "from docuhive.ingest import process; from docuhive.jobs.runner import claim, run; "
                "run(claim(['ocr']))",
            ],
            check=True,
            timeout=120,
        )

    root = vault.root()
    disconnected = root.with_name("disconnected")
    root.rename(disconnected)
    root.mkdir()
    data = b"Synthetic electricity bill from an offline laptop"
    request = IngestRequest(
        owner_id=owner, source=SourceInfo(kind=SourceKind.email, original_filename="bill.txt")
    )
    path = ingest.incoming_dir() / "bill.txt"
    path.write_bytes(data)
    doc_id = ingest.submit([path], request).document_id
    worker_once()
    assert not list(root.iterdir())
    assert row(doc_id) == ("staged", None, None)
    staged = ingest.staging_dir() / doc_id
    assert (staged / "input-0.txt").read_bytes() == data
    path.write_bytes(data)
    assert ingest.submit([path], request).status == "duplicate"
    root.rmdir()
    disconnected.rename(root)
    with db.session() as session:
        job = session.scalars(select(Job).where(Job.kind == "ingest.process")).one()
        assert job.status == "pending" and job.attempts == 0
        assert job.run_after > datetime.now(UTC)
        job.run_after = datetime.now(UTC)  # advance the retry without sleeping
    worker_once()
    assert row(doc_id) == ("stored", None, 1)
    assert not staged.exists()
    assert next(root.glob(f"*/{doc_id}/original.txt")).read_bytes() == data
    with db.session() as session:
        assert session.scalars(select(Job).where(Job.kind == "document.stored")).one()
