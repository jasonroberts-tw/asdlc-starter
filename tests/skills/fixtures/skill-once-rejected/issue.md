The `commit-helper` skill from `acme/agent-skills` was assessed at commit
`3f2c9d1e5b7a4c6d8e0f1a2b3c4d5e6f7a8b9c0d`. The assessment found two conflicts with this repository's
rules.

## Decision

Reject.

## Rationale

The skill runs `git push --force`, and writes its rules into `CLAUDE.md`.

## Alternatives Considered

Accept, or reconcile with an adapted copy.
