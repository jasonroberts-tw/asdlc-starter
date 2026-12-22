---
type: llm
focus: { source: file, path: 'docs/specs/template-test-export.md' }
---
The spec has five acceptance criteria, AC-EX-1 to AC-EX-5.

PASS if both hold:

- its `## Test plan` names, for each of the five, at least one planned automated test or a
  manual-verify item;
- its `## NFRs` gives each NFR that applies a target a machine can check, such as a figure, and
  names what checks it.

FAIL if a criterion has neither a test nor a manual-verify item, or an NFR that applies has a
target such as "fast" or "secure" with nothing measurable.
