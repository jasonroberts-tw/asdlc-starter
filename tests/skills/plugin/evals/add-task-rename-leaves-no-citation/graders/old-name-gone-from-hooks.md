---
type: regex
target: { source: file, path: 'git-hooks.yml' }
pattern: 'template:origin'
match: not_contains
---
