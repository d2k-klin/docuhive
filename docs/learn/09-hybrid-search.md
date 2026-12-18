# Hybrid search and saved knowledge bases

**In one sentence.** Combine word matches and meaning matches by rank, then apply
the same saved scope and document permissions to both.

**Why DocuHive needs it.** An invoice number needs an exact match; a question like
“What do I pay for electricity?” may use different words from the bill.

## How it works

```mermaid
flowchart LR
  Q[Question and saved filters] --> P[Visible documents in scope]
  P --> F[Full-text candidates]
  P --> S[Semantic candidates]
  F --> R[Reciprocal rank fusion]
  S --> R
  R --> C[Limit chunks per document]
  C --> H[Ranked hits and document links]
```

PostgreSQL stems German and English words and removes accents. Its full-text
ranking uses word positions; a typo fallback compares titles and correspondents
using trigrams. Chunk candidates are capped before the top-50 cutoff, so a long
document cannot crowd out all other word matches. The semantic function supplies
its own top 50 candidates and applies the same permission and filter rules.

The scores of those two systems have different meanings. Reciprocal rank fusion
(RRF) uses positions instead: an item at position `r` contributes `1 / (60 + r)`.
Appearing in both lists adds both contributions. Results keep the two source ranks,
so you can see why a hit rose. Retrieval returns at most three chunks per document.
Without a semantic function, hybrid search falls back to words. Explicit semantic
mode instead reports that semantic search is unavailable.

A knowledge base stores filters, not copies of documents or embeddings. Its shared
flag makes the scope visible; it never grants access to documents. Indexing status
counts only documents the current caller can see. “Indexed” counts documents with
chunks. “Stale” counts documents whose chunks use another embedding model; these
can also be indexed. Pending or failed reindexing jobs can also overlap that count.

Document search includes stored documents without chunks. It shares fusion and
filter logic with chunk retrieval while keeping document-level full-text search:
using only chunk retrieval would hide documents when embeddings are disabled.

## In the code

- [Search and RRF](../../services/docuhive/src/docuhive/search/__init__.py)
- [Full-text and typo candidates](../../services/docuhive/src/docuhive/search/fts.py)
- [Shared filters](../../services/docuhive/src/docuhive/search/filters.py)
- [Saved scopes and indexing status](../../services/docuhive/src/docuhive/kb/__init__.py)
- [Public contracts](../shared/contracts.md#27-search--docuhivesearch)

## Run it

Run `make learn EX=09`. Two fixed candidate lists fuse without a database, network
or AI key. The example asserts that the document found by both lists wins.

## See it in the app

Open **Knowledge bases**, create a saved scope, and expand **How was this made?**.
The page shows indexed, pending, failed and stale counts with the configured
embedding model. The retrieval test panel and Ask integration are separate work
in the [knowledge-base plan](../shared/knowledge-bases.md).

In **Search**, a **Match in notes** link means the query matched a visible note through PostgreSQL full-text search. Opening it jumps to the document’s notes. Saving, editing or deleting a note rebuilds the weighted vector alongside the metadata update. Notes carry weight B, the same as senders. They are kept out of the embedding text. See [refresh_tsv](../../services/docuhive/src/docuhive/documents/__init__.py).

## Try it yourself

1. Reverse one candidate list in the example and compare the two ranks.
2. Remove the semantic list and observe the word-only ordering.
3. Create a shared scope as one user and open it as another: private documents
   must not increase the second user's document count.

## Pitfalls we hit

- Capping chunks only after the candidate cutoff lets one long document consume
  the full candidate list. Cap word matches before the cutoff as well.
- A shared knowledge base is a saved query, not a new document permission.
- Chunk FTS currently computes vectors at query time. The planned stored chunk
  vector and GIN index improve speed; they do not change the permission rule.
- Synthetic hashed embeddings prove plumbing, not paraphrase quality. Real-model
  quality and the 20,000-document latency target need their own measurements.

## Further reading

- [PostgreSQL full-text search controls](https://www.postgresql.org/docs/current/textsearch-controls.html)
- [PostgreSQL trigram matching](https://www.postgresql.org/docs/current/pgtrgm.html)

## A filing inbox that stays current

A saved view stores a condition, such as `missing="date"`. Both word and vector search apply [the same conditions](../../services/docuhive/src/docuhive/search/filters.py) within the reader’s visibility scope. Checking the raw date matters because the date used for ordering falls back to the filing date. Run the example and compare the candidates before and after a date is corrected.

Speech changes how a question is composed. The browser sends the same text request after local transcription. The existing Ask trace still shows retrieval and tool calls. See [Voice in Ask](../user-guide.md#voice-in-ask) for privacy settings.

## When exact filters miss the right invoice

A document filed as a receipt can still have an invoice heading. Searching only the invoice type loses it, while searching only the issue date also finds unrelated receipts. For simple dated invoice questions on local routes, Ask checks the visible documents, date, type and heading before reading the matching document and querying its recorded total. An upload date alone cannot establish the date of an invoice.

The test in `services/docuhive/tests/intel/test_ask.py` checks the streamed citation and amount without a model call. Several matches lead to a clarification. An invoice total alone cannot establish that the balance is outstanding.
