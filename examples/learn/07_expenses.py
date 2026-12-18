"""Run with make learn EX=7. All inputs are synthetic."""

from docuhive.agents.tools.facts import booking_payment, invoice_reference
from docuhive.agents.validators import Invalid, parse_money

try:
    parse_money("Due March 4, 2025 USD 125.50")
except Invalid:
    print("Date and price rejected together")
else:
    raise AssertionError("Expected an ambiguous amount to be rejected")
assert invoice_reference("EX-124", "") == invoice_reference(None, "Invoice number EX-124")
print("Reference matched. Also compare issuer, amount and currency.", parse_money("USD 125.50"))

proof = "Booking code: TEST42\nTotal Payment Amount 25 EUR\nCard 01.04.2025 25 EUR"
assert booking_payment(proof) == booking_payment(proof.replace("\nTotal", "\fTotal"))
assert booking_payment(proof) != booking_payment(proof.replace("TEST42", "TEST43"))
