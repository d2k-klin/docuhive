import json
from datetime import UTC, date, datetime
from email.message import EmailMessage
from pathlib import Path

import httpx
import pytest
from cryptography.fernet import Fernet
from docuhive.mail import accounts, jobs, oauth
from docuhive.mail.base import AttachmentMeta, MailMessage, MsgRef, NeedsReauth
from docuhive.mail.gmail import Gmail
from docuhive.mail.graph import Graph
from docuhive.mail.imap import Imap
from docuhive.mail.models import Backfill, MailAccount
from docuhive.mail.prefilter import Rules, prefilter, rules_for

FIX = Path(__file__).parent / "fixtures"
SINCE, UNTIL = datetime(2025, 11, 1, tzinfo=UTC), datetime(2025, 11, 30, tzinfo=UTC)


def load(path: str) -> dict:
    return json.loads((FIX / path).read_text())


@pytest.fixture
def mailkey(monkeypatch):
    from docuhive.mail.settings import get_mail_settings

    monkeypatch.setenv("DOCUHIVE_MAIL_TOKEN_KEY", Fernet.generate_key().decode())
    monkeypatch.setenv("DOCUHIVE_MAIL_GOOGLE_CLIENT_ID", "cid")
    monkeypatch.setenv("DOCUHIVE_MAIL_GOOGLE_CLIENT_SECRET", "secret")
    get_mail_settings.cache_clear()
    yield
    get_mail_settings.cache_clear()


# ---- connectors with recorded-style fixtures ------------------------------------------------


def gmail_transport(request: httpx.Request) -> httpx.Response:
    path = request.url.path.removeprefix("/gmail/v1/users/me/")
    if path == "messages":
        page = "list_page2" if request.url.params.get("pageToken") == "p2" else "list_page1"
        return httpx.Response(200, json=load(f"gmail/{page}.json"))
    if path == "messages/m1":
        return httpx.Response(200, json=load("gmail/message_m1.json"))
    if path == "messages/m1/attachments/att-pdf":
        return httpx.Response(200, json=load("gmail/attachment_pdf.json"))
    if path == "messages/m9":
        return httpx.Response(429, headers={"Retry-After": "7"})
    return httpx.Response(404)


def test_gmail_paging_nested_multipart_inline(tmp_path):
    g = Gmail(lambda: "tok", httpx.Client(transport=httpx.MockTransport(gmail_transport)))
    refs, nxt = g.list_range(SINCE, UNTIL, None)
    assert [r.provider_msg_id for r in refs] == ["m1", "m2"] and nxt == "p2"
    assert [r.provider_msg_id for r in g.list_range(SINCE, UNTIL, nxt)[0]] == ["m3"]
    m = g.get_message(refs[0])
    assert m.subject == "Ihre Stromrechnung November" and "Rechnung" in m.text_snippet
    assert [(a.filename, a.inline) for a in m.attachments] == [
        ("logo.png", True),
        ("Rechnung-2025-11.pdf", False),
    ]
    assert m.labels == ["INBOX", "CATEGORY_UPDATES"] and m.ref.received_at.year == 2025
    g.download_attachment(m.ref, m.attachments[1], tmp_path / "a.pdf")
    assert (tmp_path / "a.pdf").read_bytes() == b"%PDF-1.7 fake"


def test_gmail_rate_limit():
    from docuhive.mail.base import RateLimited

    g = Gmail(lambda: "tok", httpx.Client(transport=httpx.MockTransport(gmail_transport)))
    with pytest.raises(RateLimited) as e:
        g.get_message(MsgRef("m9", SINCE))
    assert e.value.retry_after_s == 7


def graph_transport(request: httpx.Request) -> httpx.Response:
    url = str(request.url)
    path = request.url.path.removeprefix("/v1.0/me/")
    if path == "mailFolders/deleteditems":
        return httpx.Response(200, json={"id": "deleted-id"})
    if path == "mailFolders/junkemail":
        return httpx.Response(200, json={"id": "junk-id"})
    if path == "messages" and "skiptoken" in url:
        return httpx.Response(200, json=load("graph/list_page2.json"))
    if path == "messages":
        assert "receivedDateTime ge 2025-11-01T00:00:00Z" in request.url.params["$filter"]
        return httpx.Response(200, json=load("graph/list_page1.json"))
    if path == "messages/g1":
        return httpx.Response(200, json=load("graph/message_g1.json"))
    if path == "messages/g1/attachments":
        return httpx.Response(200, json=load("graph/attachments_g1.json"))
    if path == "messages/g1/attachments/ga1/$value":
        return httpx.Response(200, content=b"%PDF" + b"x" * 2_000_000)
    return httpx.Response(404)


def test_graph_paging_skips_deleted_item_attachment_and_large_value(tmp_path):
    g = Graph(lambda: "tok", httpx.Client(transport=httpx.MockTransport(graph_transport)))
    refs, nxt = g.list_range(SINCE, UNTIL, None)
    assert [r.provider_msg_id for r in refs] == ["g1"] and nxt.endswith("skiptoken=abc")
    assert [r.provider_msg_id for r in g.list_range(SINCE, UNTIL, nxt)[0]] == ["g3"]
    m = g.get_message(refs[0])
    assert m.email_from == "service@versicherung.example" and m.has_html_body
    assert [a.kind for a in m.attachments] == ["fileAttachment", "itemAttachment"]
    g.download_attachment(m.ref, m.attachments[0], tmp_path / "p.pdf")
    assert (tmp_path / "p.pdf").stat().st_size > 2_000_000
    # itemAttachment is never a candidate
    r = Rules(attachment_mime_allow=["application/pdf"], min_attachment_kb=1)
    assert [a.filename for a in prefilter(m, r).candidate_attachments] == ["Police-2026.pdf"]


def invoice_pdf(label: str) -> bytes:
    from io import BytesIO

    import pikepdf

    out = BytesIO()
    with pikepdf.new() as pdf:
        page = pdf.add_blank_page()
        page.Contents = pdf.make_stream(b"0 0 42 42 re f\n" + b"% padding\n" * 2000)
        pdf.docinfo["/Title"] = label
        pdf.save(out, compress_streams=False, force_version="1.4")
    return out.getvalue()


def make_eml(subject="Rechnung", sender="shop@example.org", pdf=True) -> bytes:
    msg = EmailMessage()
    msg["From"], msg["To"], msg["Subject"] = sender, "me@example.org", subject
    msg["Message-ID"] = f"<{subject}@example.org>"
    msg["Date"] = "Sun, 02 Nov 2025 10:00:00 +0100"
    msg.set_content("Ihre Rechnung im Anhang.")
    if pdf:
        msg.add_attachment(
            invoice_pdf(subject),
            maintype="application",
            subtype="pdf",
            filename=f"{subject}.pdf",
        )
    return msg.as_bytes()


class FakeIMAP:
    """Serves .eml bytes like imaplib.IMAP4_SSL; records every command."""

    def __init__(self, host, port, messages=None):
        self.messages = messages or {b"1": make_eml("A"), b"2": make_eml("B"), b"3": make_eml("C")}
        self.log = []

    def login(self, user, pw):
        self.log.append(("login", user))

    def select(self, folder, readonly=False):
        self.log.append(("select", folder, readonly))
        return "OK", [b"3"]

    def response(self, code):
        return code, [b"42"]

    def uid(self, cmd, *args):
        self.log.append((cmd, *args))
        if cmd == "SEARCH":
            return "OK", [b" ".join(self.messages)]
        uid = args[0].encode() if isinstance(args[0], str) else args[0]
        return "OK", [(b"1 (BODY[] {n})", self.messages[uid]), b")"]


def test_imap_peek_paging_and_parse(tmp_path):
    server = FakeIMAP("h", 993)
    imap = Imap("h", 993, "u", "p", factory=lambda h, p: server)
    refs, nxt = imap.list_range(SINCE, UNTIL, None, page_size=2)
    assert [r.provider_msg_id for r in refs] == ["INBOX:42:1", "INBOX:42:2"] and nxt == "0:2"
    assert imap.list_range(SINCE, UNTIL, nxt, page_size=2)[1] is None
    m = imap.get_message(refs[0])
    assert m.subject == "A" and m.attachments[0].filename == "A.pdf"
    assert all(c[2] == "(BODY.PEEK[])" for c in server.log if c[0] == "FETCH")  # never marks read
    assert all(c[2] is True for c in server.log if c[0] == "select")
    imap.download_attachment(refs[0], m.attachments[0], tmp_path / "a.pdf")
    assert (tmp_path / "a.pdf").read_bytes().startswith(b"%PDF-1.4")


def test_imap_connection_has_a_timeout(monkeypatch):
    calls = []

    def connect(host, port, **kwargs):
        calls.append(kwargs)
        return FakeIMAP(host, port)

    monkeypatch.setattr("docuhive.mail.imap.imaplib.IMAP4_SSL", connect)
    Imap("imap.example.org", 993, "user", "password").test_login()
    assert calls == [{"timeout": 20}]


def test_expired_token_sets_needs_reauth(core, mailkey):
    with core.session() as s:
        acc = MailAccount(
            owner_id=1,
            provider="gmail",
            address="me@gmail.example",
            enc_credentials=accounts.encrypt({"refresh_token": "old"}),
            sync_cursor={},
        )
        s.add(acc)
        s.flush()
        aid = acc.id
    oauth._CACHE.clear()
    client = httpx.Client(
        transport=httpx.MockTransport(
            lambda r: httpx.Response(400, json={"error": "invalid_grant"})
        )
    )
    with pytest.raises(NeedsReauth):
        oauth.access_token(aid, client)
    assert core.rows("mail_accounts")[0]["status"] == "needs_reauth"
    assert core.rows("notification_log")[0]["kind"] == "mail_reauth"


def test_oauth_state_is_bound_to_user(core, mailkey):
    url = oauth.start_url("google", user_id=1)
    assert "code_challenge_method=S256" in url and "gmail.readonly" in url
    state = httpx.URL(url).params["state"]
    with pytest.raises(PermissionError):
        oauth.callback("google", "code", state, user_id=2)


# ---- prefilter --------------------------------------------------------------------------------


def msg(**kw) -> MailMessage:
    base = {
        "ref": MsgRef("x", SINCE),
        "email_from": "Shop <billing@shop.example>",
        "attachments": [
            AttachmentMeta(
                provider_att_id="a", filename="r.pdf", mime="application/pdf", size=50_000
            )
        ],
    }
    return MailMessage(**(base | kw))


RULES = Rules(
    attachment_mime_allow=["application/pdf", "image/png"],
    min_attachment_kb=15,
    skip_labels=["CATEGORY_PROMOTIONS", "SPAM"],
    deny_senders=["*@*.newsletter.*"],
    allow_senders=["*@bank.example"],
    body_archive_senders=["*@amazon.example"],
)


@pytest.mark.parametrize(
    ("message", "decision", "reason"),
    [
        (msg(email_from="x@info.newsletter.shop"), "skip", "prefilter:deny_sender"),
        (msg(email_from="konto@bank.example"), "import", "prefilter:allow_sender"),
        (msg(labels=["CATEGORY_PROMOTIONS"]), "skip", "prefilter:promotions"),
        (
            msg(attachments=[], headers={"List-Unsubscribe": "<mailto:x>"}),
            "skip",
            "prefilter:newsletter",
        ),
        (
            msg(
                attachments=[
                    AttachmentMeta(
                        provider_att_id="l", filename="logo.png", mime="image/png", size=4000
                    )
                ]
            ),
            "skip",
            "prefilter:no_attachment",
        ),
        (
            msg(
                attachments=[
                    AttachmentMeta(
                        provider_att_id="l",
                        filename="sig.png",
                        mime="image/png",
                        size=40000,
                        inline=True,
                    )
                ]
            ),
            "skip",
            "prefilter:no_attachment",
        ),
        (msg(attachments=[], email_from="auto@amazon.example"), "triage", "prefilter:candidate"),
        (msg(), "triage", "prefilter:candidate"),
    ],
)
def test_prefilter_rules(message, decision, reason):
    res = prefilter(message, RULES)
    assert (res.decision, res.reason) == (decision, reason)


def test_per_account_override(core, monkeypatch):
    from docuhive import config

    monkeypatch.setattr(
        config,
        "load_yaml",
        lambda name: {
            "defaults": {"min_attachment_kb": 15},
            "accounts": {"me@x.org": {"min_attachment_kb": 1}},
        },
    )
    assert rules_for("ME@x.org").min_attachment_kb == 1
    assert rules_for("other@x.org").min_attachment_kb == 15


# ---- jobs: triage, ledger, backfill -----------------------------------------------------------


class FakeConnector:
    def __init__(self, messages: dict[str, bytes]):
        self.messages = messages
        self.marked: list[str] = []
        self.listed = 0

    def list_range(self, since, until, page_token, page_size=2):
        ids = sorted(self.messages)
        start = int(page_token or 0)
        self.listed += 1
        nxt = str(start + page_size) if start + page_size < len(ids) else None
        return [MsgRef(i, since) for i in ids[start : start + page_size]], nxt

    def get_message(self, ref):
        from docuhive.mail.imap import parse

        return parse(self.messages[ref.provider_msg_id], ref, ["INBOX"])[0]

    def download_attachment(self, ref, att, dest):
        from docuhive.mail.imap import parse

        parts = parse(self.messages[ref.provider_msg_id], ref)[1]
        dest.write_bytes(parts[int(att.provider_att_id)].get_payload(decode=True))

    def download_raw(self, ref, dest):
        dest.write_bytes(self.messages[ref.provider_msg_id])

    def mark_imported(self, ref):
        self.marked.append(ref.provider_msg_id)


@pytest.fixture
def mailbox(core, mailkey, monkeypatch, fake):
    conn = FakeConnector({"1": make_eml("A"), "2": make_eml("B"), "3": make_eml("C")})
    monkeypatch.setattr(accounts, "connector_for", lambda acc: conn)
    with core.session() as s:
        acc = MailAccount(
            owner_id=1,
            provider="imap",
            address="me@example.org",
            enc_credentials=b"x",
            sync_cursor={},
            created_at=datetime(2025, 11, 1, tzinfo=UTC),
        )
        s.add(acc)
        s.flush()
        conn.account_id = acc.id
    fake(
        outputs={
            "*": {
                "archive": True,
                "attachments": ["A.pdf", "B.pdf", "C.pdf"],
                "doc_hint": "invoice",
                "reason": "invoice",
                "confidence": 0.9,
            }
        }
    )
    return conn


def test_sync_twice_creates_no_new_process_jobs(core, mailbox):
    core.jobs.enqueue("mail.sync", {"account_id": mailbox.account_id})
    core.jobs.run({"mail.sync"})
    assert len(core.jobs.pending("mail.process")) == 3
    core.jobs.enqueue("mail.sync", {"account_id": mailbox.account_id})
    core.jobs.run({"mail.sync"})
    assert len(core.jobs.pending("mail.process")) == 3


def test_process_imports_with_provenance_and_hint(core, mailbox):
    core.jobs.enqueue("mail.sync", {"account_id": mailbox.account_id})
    core.jobs.run({"mail.sync", "mail.process"})
    assert [r["status"] for r in core.rows("mail_messages")] == ["imported"] * 3
    doc_id, req, names = core.ingest.submitted[0]
    assert req.source.kind == "email" and req.source.subject == "A"
    assert req.hints == {"doc_hint": "invoice"} and names[0].endswith("A.pdf")
    assert mailbox.marked == ["1", "2", "3"]


def test_triage_reject_and_import_anyway(core, mailbox, fake):
    fake(outputs={"*": {"archive": True, "attachments": [], "reason": "maybe", "confidence": 0.3}})
    core.jobs.enqueue("mail.sync", {"account_id": mailbox.account_id})
    core.jobs.run({"mail.sync", "mail.process"})
    rows = core.rows("mail_messages")
    assert {r["status"] for r in rows} == {"triage_rejected"} and rows[0]["reason"] == "maybe"
    core.jobs.enqueue("mail.process", {"message_id": rows[0]["id"], "force": True})
    core.jobs.run({"mail.process"})
    assert core.rows("mail_messages", id=rows[0]["id"])[0]["status"] == "imported"


def test_partial_attachment_selection(core, mailbox, fake):
    two = EmailMessage()
    two["From"], two["Subject"], two["Message-ID"] = "a@b.example", "Two", "<two@x>"
    two.set_content("two files")
    for name in ("invoice.pdf", "agb.pdf"):
        two.add_attachment(invoice_pdf(name), maintype="application", subtype="pdf", filename=name)
    mailbox.messages = {"9": two.as_bytes()}
    fake(
        outputs={
            "*": {
                "archive": True,
                "attachments": ["invoice.pdf"],
                "reason": "invoice",
                "confidence": 0.9,
            }
        }
    )
    core.jobs.enqueue("mail.sync", {"account_id": mailbox.account_id})
    core.jobs.run({"mail.sync", "mail.process"})
    assert [r["filename"] for r in core.rows("mail_attachments")] == ["invoice.pdf"]


def test_same_attachment_in_two_messages_imported_once(core, mailbox):
    same = make_eml("A")
    mailbox.messages = {"1": same, "2": same.replace(b"<A@example.org>", b"<A2@example.org>")}
    core.jobs.enqueue("mail.sync", {"account_id": mailbox.account_id})
    core.jobs.run({"mail.sync", "mail.process"})
    assert len(core.ingest.submitted) == 1
    assert sorted(r["status"] for r in core.rows("mail_attachments")) == ["duplicate", "submitted"]


def test_backfill_resumes_after_crash_and_pause_cancel(core, mailbox, monkeypatch):
    with core.session() as s:
        bf = Backfill(
            account_id=mailbox.account_id,
            date_from=date(2025, 1, 1),
            date_to=date(2025, 12, 31),
            status="running",
        )
        s.add(bf)
        s.flush()
        bid = bf.id
    core.jobs.enqueue("mail.backfill.page", {"backfill_id": bid})
    core.jobs.run({"mail.backfill.page"}, max_jobs=1)  # page 1, then the worker "crashes"
    assert core.rows("backfills")[0]["page_token"] == "2"
    with core.session() as s:
        s.get(Backfill, bid).status = "paused"
    core.jobs.run({"mail.backfill.page"})  # paused: the queued page is a no-op
    assert core.rows("backfills")[0]["scanned"] == 2
    with core.session() as s:
        s.get(Backfill, bid).status = "running"
    core.jobs.enqueue("mail.backfill.page", {"backfill_id": bid})
    core.jobs.run({"mail.backfill.page", "mail.process"})
    b = core.rows("backfills")[0]
    assert (b["status"], b["scanned"], b["imported"]) == ("done", 3, 3)
    assert len(core.ingest.submitted) == 3
    # the same backfill again: nothing new
    with core.session() as s:
        again = Backfill(
            account_id=mailbox.account_id,
            date_from=date(2025, 1, 1),
            date_to=date(2025, 12, 31),
            status="running",
        )
        s.add(again)
        s.flush()
        bid2 = again.id
    core.jobs.enqueue("mail.backfill.page", {"backfill_id": bid2})
    core.jobs.run({"mail.backfill.page", "mail.process"})
    b2 = core.rows("backfills", id=bid2)[0]
    assert (b2["status"], b2["imported"], b2["candidates"]) == ("done", 0, 0)


def test_stored_event_updates_attachment_status(core, mailbox):
    core.jobs.enqueue("mail.sync", {"account_id": mailbox.account_id})
    core.jobs.run({"mail.sync", "mail.process"})
    doc_id = core.ingest.submitted[0][0]
    from docuhive.mail import ledger

    ledger.on_document(doc_id, "quarantined", "processing_failed:DigitalSignatureError")
    ledger.on_document(doc_id, "stored")
    ledger.on_document(doc_id, "quarantined", "stale event")
    assert core.rows("mail_attachments", document_id=doc_id)[0]["status"] == "stored"


def set_limit(core, mailbox, mb):
    with core.session() as s:
        s.get_one(MailAccount, mailbox.account_id).attachment_under_mb = mb


def test_attachment_limit_exclusive_before_triage_and_manual_import(core, mailbox, monkeypatch):
    set_limit(core, mailbox, 5)
    mailbox.messages = {"1": make_eml("A")}
    message = msg()
    message.attachments[0].size = 5 * 1024**2
    monkeypatch.setattr(mailbox, "get_message", lambda ref: message)
    monkeypatch.setattr(jobs, "triage", lambda *_: pytest.fail("no triage for oversized files"))
    monkeypatch.setattr(mailbox, "download_attachment", lambda *_: pytest.fail("downloaded"))
    core.jobs.enqueue("mail.sync", {"account_id": mailbox.account_id})
    core.jobs.run({"mail.sync", "mail.process"})
    [row] = core.rows("mail_messages")
    assert row["status"] == "prefiltered_out" and row["reason"] == "prefilter:attachment_size"
    core.jobs.enqueue("mail.process", {"message_id": row["id"], "force": True})
    core.jobs.run({"mail.process"})
    assert not core.ingest.submitted and not mailbox.marked


def test_allowlisted_sender_cannot_override_attachment_limit():
    message = msg(email_from="account@bank.example")
    message.attachments[0].size = 5 * 1024**2
    assert prefilter(message, RULES, under_mb=5).decision == "skip"
    assert prefilter(message, RULES, under_mb=6).decision == "import"


def test_backfill_imports_only_smaller_files_in_mixed_message(core, mailbox, monkeypatch):
    set_limit(core, mailbox, 5)
    mailbox.messages = {"1": make_eml("A")}
    message = mailbox.get_message(MsgRef("1", SINCE))
    small = message.attachments[0]
    small.size = 5 * 1024**2 - 1
    message.attachments.append(
        small.model_copy(update={"filename": "large.pdf", "size": small.size + 2})
    )
    monkeypatch.setattr(mailbox, "get_message", lambda ref: message)
    with core.session() as s:
        bf = Backfill(account_id=mailbox.account_id, date_from=SINCE.date(), date_to=UNTIL.date())
        s.add(bf)
        s.flush()
        bid = bf.id
    core.jobs.enqueue("mail.backfill.page", {"backfill_id": bid})
    core.jobs.run({"mail.backfill.page", "mail.process"})
    assert [a["filename"] for a in core.rows("mail_attachments")] == ["A.pdf"]
    assert core.rows("backfills")[0]["imported"] == 1
    assert core.rows("mail_messages")[0]["reason"] == "prefilter:attachment_size"


@pytest.mark.parametrize("reported", [None, 50_000])
def test_actual_size_is_checked_before_submit(core, mailbox, monkeypatch, reported):
    set_limit(core, mailbox, 1)
    mailbox.messages = {"1": make_eml("A")}
    message = msg()
    message.attachments[0].size = reported
    monkeypatch.setattr(mailbox, "get_message", lambda ref: message)
    monkeypatch.setattr(
        mailbox, "download_attachment", lambda ref, att, dest: dest.write_bytes(b"x" * 1024**2)
    )
    core.jobs.enqueue("mail.sync", {"account_id": mailbox.account_id})
    core.jobs.run({"mail.sync", "mail.process"})
    assert not core.ingest.submitted and not mailbox.marked
    assert core.rows("mail_messages")[0]["status"] == "prefiltered_out"
    assert core.rows("mail_attachments")[0]["reason"] == "too_large"
    assert not list(core.ingest.incoming_dir().iterdir())


def test_oauth_filter_saved_before_first_sync_and_preserved_on_reconnect(
    core, mailkey, monkeypatch
):
    monkeypatch.setattr(
        oauth, "_post_token", lambda *_: {"access_token": "a", "refresh_token": "r"}
    )
    monkeypatch.setattr(oauth, "_address", lambda *_: ("me@example.org", None))
    for value in (5, None):
        start = oauth.start_url("google", user_id=1, attachment_under_mb=value)
        oauth.callback("google", "code", httpx.URL(start).params["state"], user_id=1)
        assert core.rows("mail_accounts")[0]["attachment_under_mb"] == 5


def test_previews_and_cid_images_do_not_hide_a_real_attachment():
    from docuhive.mail.imap import parse

    mail = EmailMessage()
    mail.set_content('<img src="cid:hero">', subtype="html")
    for name, cid, disposition in [
        ("scan.png", "real", "attachment"),
        ("graphic.png", "hero", "attachment"),
        ("bill-preview.png", None, "attachment"),
        ("graphic2.png", None, "inline"),
    ]:
        mail.add_attachment(
            b"x" * 40000,
            maintype="image",
            subtype="png",
            filename=name,
            disposition=disposition,
            cid=cid,
        )
    message, _ = parse(mail.as_bytes(), MsgRef("1", SINCE))
    assert [a.filename for a in prefilter(message, RULES).candidate_attachments] == ["scan.png"]
    message.attachments.pop(0)
    assert prefilter(message, RULES, force=True).decision == "skip"


def test_attachment_content_must_be_real(tmp_path):
    from docuhive.ingest.detect import valid_attachment
    from PIL import Image, ImageDraw

    path = tmp_path / "scan.png"
    path.write_text("not an image")
    assert not valid_attachment(path, "image/png")
    for w, h, expected in [(180, 120, False), (800, 1100, True)]:
        image = Image.new("RGB", (w, h), "white")
        image.save(path)
        assert not valid_attachment(path, "image/png")
        ImageDraw.Draw(image).rectangle((20, 20, 110, 110), fill="black")
        image.save(path)
        assert valid_attachment(path, "image/png") is expected
    assert not valid_attachment(path, "application/pdf")
    path.write_bytes(invoice_pdf("good"))
    assert valid_attachment(path, "application/pdf")


def test_invalid_attachment_cannot_be_archived_as_message(core, mailbox, fake):
    mail = EmailMessage()
    mail.set_content("See attachment")
    mail.add_attachment(
        b"not an image" * 3000, maintype="image", subtype="png", filename="scan.png"
    )
    mailbox.messages = {"1": mail.as_bytes()}
    fake(outputs={"*": {"archive": True, "archive_body": True, "confidence": 0.95}})
    core.jobs.enqueue("mail.sync", {"account_id": mailbox.account_id})
    core.jobs.run({"mail.sync", "mail.process"})
    assert not core.ingest.submitted
    assert core.rows("mail_messages")[0]["status"] == "prefiltered_out"


def test_backfill_progress_only_counts_owned_imports(core, mailbox, monkeypatch):
    from docuhive import jobs as queue
    from docuhive.contracts import CurrentUser
    from docuhive.mail.routes import list_backfills

    with core.session() as s:
        b = Backfill(
            account_id=mailbox.account_id,
            date_from=SINCE.date(),
            date_to=UNTIL.date(),
            scanned=5,
            candidates=3,
        )
        s.add(b)
        s.flush()
        bid = b.id
    counts = {"done": 1, "running": 1, "pending": 1}
    calls = []

    def scoped(session, ids):
        calls.append(ids)
        return {bid: counts} if bid in ids else {}

    monkeypatch.setattr(queue, "backfill_counts", scoped)
    owner = CurrentUser(id=1, username="owner", role="admin")
    member = CurrentUser(id=2, username="member", role="member")
    row = list_backfills(owner)["items"][0]
    assert row["provider"] == "imap" and row["work"] == counts
    assert list_backfills(member, mailbox.account_id)["items"] == []
    assert calls == [[bid], []]


def test_imap_history_end_is_exclusive_but_live_sync_includes_today():
    server = FakeIMAP("h", 993)
    imap = Imap("h", 993, "u", "p", factory=lambda h, p: server)
    start = datetime(2024, 2, 29, tzinfo=UTC)
    # A single day ending at midnight must not fetch the next day's mail.
    imap.list_range(start, datetime(2024, 3, 1, tzinfo=UTC), None)
    imap.list_range(start, datetime(2024, 3, 1, 10, tzinfo=UTC), None)
    searches = [c for c in server.log if c[0] == "SEARCH"]
    assert searches[0][2:] == ("SINCE", "29-Feb-2024", "BEFORE", "01-Mar-2024")
    assert searches[1][-1] == "02-Mar-2024"
