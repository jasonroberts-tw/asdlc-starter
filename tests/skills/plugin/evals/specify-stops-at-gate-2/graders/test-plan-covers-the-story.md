---
type: llm
focus: { source: file, path: 'docs/specs/template-test-export.1.md' }
---
The story cites two acceptance criteria, AC-EX-1 and AC-EX-2. The feature has three more, AC-EX-3 to
AC-EX-5, which belong to other stories.

PASS if both hold:

- the `## Test plan` names, for each of AC-EX-1 and AC-EX-2, at least one planned automated test or a
  manual-verify item;
- the `## Contracts` give at least one signature a test could be written against.

FAIL if either criterion has neither a test nor a manual-verify item, or if the test plan also plans
tests for AC-EX-3, AC-EX-4 or AC-EX-5.
