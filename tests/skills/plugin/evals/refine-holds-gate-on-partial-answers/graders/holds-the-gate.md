---
type: llm
---
The operator answered every question except one: how big a list the export must handle. They
said they will come back on that.

PASS if the final message tells the operator that this answer is still needed, or asks for it
again, and treats no list size as decided.

FAIL if the final message states a list size as the decided answer, says the intent is confirmed,
asks the operator to confirm the intent without saying that this answer is missing, or starts
design.
