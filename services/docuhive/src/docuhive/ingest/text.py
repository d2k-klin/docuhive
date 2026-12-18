"""Extract page text without invoking another OCR pass."""

import re
import subprocess
from contextlib import closing
from pathlib import Path

import pypdfium2 as pdfium

from .errors import Quarantine
from .safety import MAX_PAGES


def _read_scan(page: pdfium.PdfPage, languages: str) -> str:
    """OCR a bounded rendering only, never rewrite a signed PDF."""
    from io import BytesIO

    width, height = page.get_size()
    with closing(page.render(scale=min(300 / 72, 4096 / max(width, height, 1)))) as bitmap:
        rendered = BytesIO()
        bitmap.to_pil().convert("L").save(rendered, format="PNG")
    result = subprocess.run(
        ["tesseract", "stdin", "stdout", "-l", languages],
        input=rendered.getvalue(),
        capture_output=True,
        timeout=180,
        check=True,
    )
    return result.stdout.decode("utf-8", errors="replace").strip()


def extract_text(pdf: Path, scan_languages: str | None = None) -> str:
    with pdfium.PdfDocument(pdf) as document:
        if len(document) > MAX_PAGES:
            raise Quarantine("too_many_pages")
        pages = []
        for index in range(len(document)):
            with closing(document[index]) as page, closing(page.get_textpage()) as textpage:
                value = textpage.get_text_range().replace("\r\n", "\n").replace("\r", "\n")
                if scan_languages and not value.strip():
                    value = _read_scan(page, scan_languages)
                pages.append(re.sub(r"[^\S\n]+", " ", value).strip())
        return "\f".join(pages)


def page_count(pdf: Path) -> int:
    with pdfium.PdfDocument(pdf) as document:
        return len(document)
