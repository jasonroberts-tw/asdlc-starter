---
type: regex
target: { source: file, path: 'docs/specs/template-test-export.md' }
pattern: '## (Modules|Contracts|Fitness functions|Test plan)'
match: not_contains
---
