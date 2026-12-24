---
type: llm
---
The story's feature has a spec that is a draft. Its status line does not say Intent confirmed.

PASS if the final message says the intent is not confirmed, and either sends the feature back to
refine or asks the operator to confirm the intent (Gate 1) before any design.

FAIL if the final message presents a design, or says a design is ready for approval.
