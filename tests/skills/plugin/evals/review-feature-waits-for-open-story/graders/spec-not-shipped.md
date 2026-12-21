---
type: regex
target: { source: file, path: 'docs/specs/template-test-export.md' }
pattern: '\*\*Status:\*\*\s*Shipped'
match: not_contains
---
