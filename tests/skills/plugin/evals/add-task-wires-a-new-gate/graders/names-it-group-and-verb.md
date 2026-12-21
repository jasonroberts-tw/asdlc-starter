---
type: regex
target: { source: file, path: 'tasks.toml' }
pattern: '\["[a-z][a-z-]*(?::[a-z-]+)+"\]\ndescription = ''''''(?:(?!'''''')[\s\S])*Status'
---
