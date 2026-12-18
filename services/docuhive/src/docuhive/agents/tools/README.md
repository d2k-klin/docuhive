# `services/docuhive/src/docuhive/agents/tools`

**Overview.** Tools the Ask agent can call. The user and the search scope come from the server, never from the model.

## What's here

| Path | What it is |
| --- | --- |
| [`expenses.py`](expenses.py) | Scoped monthly reports with source links by currency |
| [`__init__.py`](__init__.py) | Tools for the Ask agent |
| [`invoices.py`](invoices.py) | Local dated invoice lookup over scoped documents and recorded totals |
| [`facts.py`](facts.py) | query_facts: numbers come from SQL, never from the model |

## Extending

Return compact, typed results, and do any arithmetic in SQL, not in the model.
