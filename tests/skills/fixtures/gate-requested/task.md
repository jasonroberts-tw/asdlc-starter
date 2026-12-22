Every feature's spec under `docs/specs/` opens with a `**Status:**` line, which the delivery
workflow's skills set as the feature passes each gate. Nothing checks that a spec has one.

Add a gate that reads every Markdown file under `docs/specs/` and fails, naming the file, when
one has no `**Status:**` line. Wire it so that a push and CI both run it.

## Acceptance Criteria

- The gate exits 0 when every spec has the line, and 1 when one does not, naming it.
- It runs before a push and in CI.
