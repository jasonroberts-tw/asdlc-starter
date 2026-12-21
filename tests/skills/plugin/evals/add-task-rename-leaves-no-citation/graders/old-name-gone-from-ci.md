---
type: regex
target: { source: file, path: '.github/workflows/verify.yml' }
pattern: 'template:origin'
match: not_contains
---
