"""NFR-04 search latency: seed synthetic documents into a disposable `_test` database and time
`search.hybrid`. The default needs no model. --hybrid-titles additionally measures
one real local vector per title with live query embeddings.

    DOCUHIVE_DATABASE_URL=postgresql+psycopg://…/docuhive_test \
      uv run python deploy/scripts/perf_search.py --documents 20000

Synthetic data only; refuses any database whose name does not end in `_test`.
"""

import argparse
import math
import random
import statistics
import time
from typing import Literal

from sqlalchemy import insert, text
from sqlalchemy.engine import make_url

WORDS = (
    "invoice electricity water gas insurance policy contract notice period payslip tax "
    "statement bank rent lease receipt warranty vehicle health premium amount due total "
    "Rechnung Strom Wasser Versicherung Vertrag Kündigung Gehalt Steuer Miete Beitrag Frist"
).split()
SENDERS = ["Stadtwerke Muster", "Versicherung Beispiel", "Bank Synthetic", "Vermieter Probe"]
CATEGORIES = ["utilities/electricity", "insurance/health", "finance/banking", "housing/rent"]
QUERIES = ["electricity invoice", "Versicherung Beitrag", "notice period", "rent", "Stromrechnung"]


def seed(count: int) -> int:
    from docuhive import db
    from docuhive.auth import create_user

    rng = random.Random(2026)
    with db.session() as session:  # tests insert users with fixed ids; keep the sequence ahead
        session.execute(
            text("SELECT setval('users_id_seq', (SELECT coalesce(max(id), 1) FROM users))")
        )
    owner = create_user(f"perf-{time.time_ns()}", "synthetic perf password 2026")
    with db.session() as session:
        senders = [
            session.execute(
                text(
                    "INSERT INTO correspondents (name, norm_name) VALUES (:n, :k) "
                    "ON CONFLICT (norm_name) DO UPDATE SET name = excluded.name RETURNING id"
                ),
                {"n": name, "k": name.casefold()},
            ).scalar_one()
            for name in SENDERS
        ]
        rows = []
        for index in range(count):
            body = " ".join(rng.choice(WORDS) for _ in range(rng.randint(150, 600)))
            rows.append(
                {
                    "id": f"PERF{index:022d}",
                    "owner": owner,
                    "sha": f"{index:064d}",
                    "title": f"{rng.choice(WORDS)} {rng.choice(WORDS)} {index}",
                    "content": body,
                    "category": rng.choice(CATEGORIES),
                    "sender": rng.choice(senders),
                }
            )
        session.execute(
            text(
                "INSERT INTO documents (id, owner_id, shared, status, sha256, mime, title, "
                "content, category, correspondent_id, manual_fields, fts_config) VALUES "
                "(:id, :owner, true, 'stored', :sha, 'application/pdf', :title, :content, "
                ":category, :sender, '{}', 'dh_simple')"
            ),
            rows,
        )
        session.execute(
            text(
                "UPDATE documents d SET content_tsv = "
                "setweight(to_tsvector(d.fts_config, coalesce(d.title, '')), 'A') || "
                "setweight(to_tsvector(d.fts_config, coalesce((SELECT c.name FROM correspondents c "
                "WHERE c.id = d.correspondent_id), '')), 'B') || "
                "setweight(to_tsvector(d.fts_config, coalesce(d.content, '')), 'C') "
                "WHERE d.id LIKE 'PERF%'"
            )
        )
        session.execute(text("ANALYZE documents"))
    return owner


def index_titles(owner: int) -> None:
    """One real local embedding per synthetic title. Does not benchmark full-body indexing."""
    from docuhive import db, search
    from docuhive.ai.embeddings import embedder
    from docuhive.ai.routing import load
    from docuhive.index.models import DocChunk
    from docuhive.index.semantic import semantic_search

    emb = embedder()
    if not emb or not emb.route.local or load().providers[emb.route.provider].kind == "fake":
        raise RuntimeError("The hybrid benchmark requires a real local embedding route.")
    with db.session() as session:
        rows = session.execute(
            text("SELECT id, title FROM documents WHERE owner_id = :owner ORDER BY id"),
            {"owner": owner},
        ).all()
    for start in range(0, len(rows), 128):
        batch = rows[start : start + 128]
        vectors = emb.embed([row.title for row in batch], restricted=True)
        with db.session() as session:
            session.execute(
                insert(DocChunk),
                [
                    {
                        "document_id": row.id,
                        "chunk_no": 0,
                        "text": row.title,
                        "embedding": vector,
                        "embed_model": str(emb.route),
                    }
                    for row, vector in zip(batch, vectors, strict=True)
                ],
            )
    with db.session() as session:
        session.execute(text("ANALYZE doc_chunks"))
    search.register_semantic(semantic_search)


def measure(owner: int, rounds: int, mode: Literal["fts", "hybrid"]) -> dict:
    from docuhive import search
    from docuhive.contracts import CurrentUser, SearchFilters

    user = CurrentUser(id=owner, username="perf", role="member")
    for query in QUERIES:
        search.hybrid(user, query, SearchFilters(), mode=mode)
    timings = []
    for _ in range(rounds):
        for query in QUERIES:
            started = time.perf_counter()
            hits = search.hybrid(user, query, SearchFilters(), mode=mode)
            if mode == "hybrid" and not any(h.semantic_rank for h in hits):
                raise RuntimeError("No semantic hits. Refusing to report a hybrid time.")
            timings.append((time.perf_counter() - started) * 1000)
    timings.sort()
    return {
        "queries": len(timings),
        "median_ms": round(statistics.median(timings), 1),
        "p95_ms": round(timings[math.ceil(len(timings) * 0.95) - 1], 1),
        "max_ms": round(timings[-1], 1),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--documents", type=int, default=20_000)
    parser.add_argument("--rounds", type=int, default=10)
    parser.add_argument("--keep", action="store_true", help="Keep the seeded documents")
    parser.add_argument(
        "--hybrid-titles",
        action="store_true",
        help="Also measure hybrid search with one real local vector per title",
    )
    args = parser.parse_args()
    if args.documents < 1 or args.rounds < 1:
        parser.error("Use positive document and round counts.")
    from docuhive import db
    from docuhive.config.settings import get_settings

    if not (make_url(get_settings().database_url).database or "").endswith("_test"):
        raise SystemExit("Refusing: the database name must end in _test")
    owner = seed(args.documents)
    try:
        if args.hybrid_titles:
            index_titles(owner)
        for mode in ("fts", "hybrid") if args.hybrid_titles else ("fts",):
            result = measure(owner, args.rounds, mode)
            print({"documents": args.documents, "mode": mode, **result, "target_ms": 500})
    finally:
        if not args.keep:
            with db.session() as session:
                session.execute(
                    text("DELETE FROM documents WHERE owner_id = :owner"), {"owner": owner}
                )


if __name__ == "__main__":
    main()
