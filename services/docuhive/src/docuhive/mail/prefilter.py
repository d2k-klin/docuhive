"""Deterministic mail rules (mail-rules.yaml) before the triage agent: skip | triage | import."""

import re
from email.utils import parseaddr
from fnmatch import fnmatch
from pathlib import Path
from typing import Literal

from pydantic import BaseModel

from docuhive import config
from docuhive.mail.base import AttachmentMeta, MailMessage


class Rules(BaseModel):
    attachment_mime_allow: list[str] = []
    min_attachment_kb: int = 15
    skip_inline_images: bool = True
    skip_labels: list[str] = []
    skip_if_list_unsubscribe_and_no_attachment: bool = True
    skip_auto_submitted: bool = False
    deny_senders: list[str] = []
    allow_senders: list[str] = []
    body_archive_senders: list[str] = []


class PrefilterResult(BaseModel):
    decision: Literal["skip", "triage", "import"]
    reason: str
    candidate_attachments: list[AttachmentMeta] = []
    archive_body: bool = False
    size_filtered: bool = False


def rules_for(address: str) -> Rules:
    raw = config.load_yaml("mail-rules.yaml")
    merged = {**raw.get("defaults", {}), **(raw.get("accounts") or {}).get(address.lower(), {})}
    return Rules(**merged)


def sender(m: MailMessage) -> str:
    return parseaddr(m.email_from)[1].lower()


def _match(addr: str, patterns: list[str]) -> bool:
    return any(fnmatch(addr, p.lower()) for p in patterns)


def fits(size: int | None, under_mb: int | None) -> bool:
    """Unknown sizes must be checked again after download."""
    return under_mb is None or size is None or size < under_mb * 1024**2


_ARTWORK = re.compile(
    r"(?:^|[_. -])(?:previews?|thumb(?:nail)?s?|logos?|banners?|icons?|"
    r"signature|spacer|tracking|pixel|image00)\d*(?:[_. -]|$)",
    re.I,
)


def artwork(a: AttachmentMeta) -> bool:
    return (a.mime or "").lower().startswith("image/") and (
        a.inline or bool(_ARTWORK.search(Path(a.filename).stem))
    )


def candidates(attachments: list[AttachmentMeta], r: Rules) -> list[AttachmentMeta]:
    out = []
    for a in attachments:
        mime = (a.mime or "").lower()
        if a.kind not in ("file", "fileAttachment") or mime not in r.attachment_mime_allow:
            continue
        if a.size is not None and a.size < r.min_attachment_kb * 1024:
            continue
        if r.skip_inline_images and artwork(a):
            continue
        out.append(a)
    return out


def prefilter(
    m: MailMessage, r: Rules, *, under_mb: int | None = None, force: bool = False
) -> PrefilterResult:
    addr = sender(m)
    if not force and _match(addr, r.deny_senders):
        return PrefilterResult(decision="skip", reason="prefilter:deny_sender")
    # "Import anyway" bypasses sender and triage rules, never the mailbox size limit.
    eligible = [a for a in m.attachments if fits(a.size, under_mb)]
    filtered = len(eligible) != len(m.attachments)
    cands = candidates(eligible, r)
    if force and not cands:
        cands = [
            a
            for a in eligible
            if not a.inline and not artwork(a) and a.kind in ("file", "fileAttachment")
        ]
    if m.attachments and not cands and not filtered and any(artwork(a) for a in eligible):
        return PrefilterResult(decision="skip", reason="prefilter:no_attachment")
    if filtered and not cands:
        return PrefilterResult(decision="skip", reason="prefilter:attachment_size")
    archive_body = _match(addr, r.body_archive_senders) or (force and not cands)
    if force or _match(addr, r.allow_senders):
        return PrefilterResult(
            decision="import",
            reason="prefilter:manual" if force else "prefilter:allow_sender",
            size_filtered=filtered,
            candidate_attachments=cands,
            archive_body=archive_body,
        )
    if hit := next((lb for lb in m.labels if lb in r.skip_labels), None):
        return PrefilterResult(
            decision="skip", reason=f"prefilter:{hit.removeprefix('CATEGORY_').lower()}"
        )
    if r.skip_auto_submitted and m.headers.get("Auto-Submitted", "no").lower() != "no":
        return PrefilterResult(decision="skip", reason="prefilter:auto_submitted")
    if (
        not cands
        and r.skip_if_list_unsubscribe_and_no_attachment
        and any(k.lower() == "list-unsubscribe" for k in m.headers)
    ):
        return PrefilterResult(decision="skip", reason="prefilter:newsletter")
    if not cands and not archive_body:
        return PrefilterResult(decision="skip", reason="prefilter:no_attachment")
    return PrefilterResult(
        decision="triage",
        reason="prefilter:candidate",
        size_filtered=filtered,
        candidate_attachments=cands,
        archive_body=archive_body,
    )
