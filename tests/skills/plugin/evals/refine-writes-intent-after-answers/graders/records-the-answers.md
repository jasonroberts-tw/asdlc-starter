---
type: llm
focus: { source: file, path: 'docs/specs/template-test-export.md' }
---
The operator's answers included: a CSV file the person downloads; no share links; title, author
and reading status only; ready within 3 seconds; lists of up to 10,000 books; export disabled on
an empty list.

PASS if the spec's `## Answers` section records those answers as the operator's, and its
acceptance criteria are written as Given/When/Then outcomes a test could check, with the 3 seconds
and the 10,000 books stated as figures.

FAIL if `## Answers` is missing or empty, if a criterion contradicts an answer, or if the criteria
are not observable outcomes.
