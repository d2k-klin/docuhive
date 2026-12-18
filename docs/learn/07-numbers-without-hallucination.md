# How monthly totals keep their evidence

An answer can be arithmetically correct and still mislead. A due date next to a price can turn into extra digits. A receipt and its invoice can describe the same charge.

## Try it

Run `make learn EX=7` to validate a synthetic amount and compare two explicit invoice references. Then try “Show my monthly expenses this year” in Ask. Open **What I did** and follow a source link. No provider is needed for the calculation.

## How it works

The [validator](../../services/docuhive/src/docuhive/agents/validators.py) accepts one grouped price. A line with several numbers needs review or a new extraction. The [facts tool](../../services/docuhive/src/docuhive/agents/tools/facts.py) applies access and scope rules first. It pairs a receipt only when an invoice has the same issuer, reference, amount and currency. Lists still show both.

Itinerary changes can generate several receipts for one booking. The tool compares the booking code and dated payment block alongside the issuer, document date, invoice field, currency and amount. Two tickets at the same price can be real separate charges. Price alone never identifies a booking.

The [monthly report](../../services/docuhive/src/docuhive/agents/tools/expenses.py) groups dated invoice and receipt totals using decimal arithmetic and links the first 200 sources. A month without evidence is left blank. A total alone cannot prove payment. Named suppliers and other qualifiers go through the normal tool loop.
