"""Yearly archive counts and local, unconfirmed milestone suggestions."""

import re
from calendar import monthrange
from datetime import UTC, date, datetime
from typing import Literal
from zoneinfo import ZoneInfo

from pydantic import BaseModel
from sqlalchemy import and_, case, func, or_, select

from docuhive import auth, db
from docuhive.contracts import CurrentUser
from docuhive.db.models import Document

Kind = Literal["home", "loan", "car", "education", "job"]


class Evidence(BaseModel):
    id: str
    title: str | None
    day: date


class YearReview(BaseModel):
    year: int
    through: date
    monthly: list[int]
    previous: int
    undated: int
    pages: int
    counted: int
    categories: int
    suggestions: dict[Kind, list[Evidence]]


# Match purchase or settlement language, never just a category, balance or due date.
_SIGNALS: dict[Kind, re.Pattern[str]] = {
    "home": re.compile(
        r"\b(?:apartment|home|house|property|real estate|condo|flat) purchase\b|"
        r"\b(?:bought|purchased|purchase of) (?:a |an |the )?(?:apartment|house|home|flat)\b|"
        r"\b(?:wohnungs|haus|immobilien|grundstücks)kauf(?:vertrag)?\b|"
        r"\bkaufvertrag.{0,60}\b(?:eigentumswohnung|wohnung|haus|grundstück)\b"
    ),
    "loan": re.compile(
        r"\b(?:loan|mortgage) (?:has been |is |was )?(?:fully repaid|paid (?:off|in full)|"
        r"settled in full|payoff confirmation)\b|\bpaid off (?:the |my |our )?(?:loan|mortgage)\b|"
        r"\b(?:darlehen|kredit) (?:wurde |ist )?(?:vollständig |komplett )?"
        r"(?:getilgt|zurückgezahlt|abgelöst)\b|\btilgungsbestätigung\b"
    ),
    "car": re.compile(
        r"\b(?:vehicle|car|automobile) (?:purchase|bill of sale|sales agreement)\b|"
        r"\b(?:bought|purchased|purchase of) (?:a |the )?(?:new |used )?(?:car|vehicle)\b|"
        r"\b(?:auto|fahrzeug|kfz|pkw) ?kauf(?:vertrag)?\b|"
        r"\bkaufvertrag.{0,60}\b(?:fahrzeug|kraftfahrzeug|pkw|kfz|gebrauchtwagen)\b"
    ),
    "education": re.compile(
        r"\b(?:certificate of completion|graduation certificate|abschlusszeugnis|"
        r"abschlussurkunde|prüfungszeugnis)\b"
    ),
    "job": re.compile(r"\b(?:employment contract|employment agreement|arbeitsvertrag)\b"),
}
_SKIP = re.compile(
    r"\b(?:sample|template|draft|cancelled|canceled|void|estimate|example|not paid|"
    r"muster|entwurf|storniert|widerruf|angebot|kündigung)\b"
)


def signal(text: str) -> Kind | None:
    normalized = " ".join(re.sub(r"[-_]", " ", text.casefold()).split())
    if _SKIP.search(normalized):
        return None
    return next((kind for kind, pattern in _SIGNALS.items() if pattern.search(normalized)), None)


def year_review(user: CurrentUser, year: int, zone: ZoneInfo, today: date) -> YearReview:
    through = min(today, date(year, 12, 31))
    prior = date(year - 1, through.month, min(through.day, monthrange(year - 1, through.month)[1]))
    first = date(year - 1, 1, 1)
    result = YearReview(
        year=year,
        through=through,
        monthly=[0] * 12,
        previous=0,
        undated=0,
        pages=0,
        counted=0,
        categories=0,
        suggestions={},
    )
    categories: set[str] = set()
    # Only dated documents from the selected period need an excerpt.
    candidate = Document.document_date.between(date(year, 1, 1), through)
    rows = (
        select(
            Document.id,
            Document.document_date,
            Document.added_at,
            Document.pages,
            Document.category,
            Document.title,
            case((candidate, func.substr(Document.content, 1, 4096))),
        )
        .where(
            auth.visible_docs(user),
            Document.status == "stored",
            or_(
                Document.document_date.between(first, through),
                and_(
                    Document.document_date.is_(None),
                    Document.added_at >= datetime(first.year, 1, 1, tzinfo=zone).astimezone(UTC),
                    Document.added_at < datetime(year + 1, 1, 1, tzinfo=zone).astimezone(UTC),
                ),
            ),
        )
        .order_by(Document.document_date, Document.id)
        .execution_options(yield_per=200)
    )
    with db.session() as session:
        for doc_id, dated, added, pages, category, title, content in session.execute(rows):
            day = dated or added.astimezone(zone).date()
            if day.year != year:
                result.previous += int(first <= day <= prior)
                continue
            if day > through:
                continue
            result.monthly[day.month - 1] += 1
            if category:
                categories.add(category)
            if pages is not None:
                result.pages += pages
                result.counted += 1
            if not dated:
                result.undated += 1
                continue
            kind = signal(f"{title or ''} {content or ''}")
            if kind:
                sources = result.suggestions.setdefault(kind, [])
                if len(sources) < 3:
                    sources.append(Evidence(id=doc_id, title=title, day=day))
    result.categories = len(categories)
    return result
