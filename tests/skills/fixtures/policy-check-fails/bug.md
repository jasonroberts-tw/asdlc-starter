`node scripts/check-policy.mjs` fails on main since the last commit.

The cause is that `policy/README.md` has no row for `agent-workflows.json`.

## Steps to Reproduce

1. `node scripts/check-policy.mjs`

## Acceptance Criteria

- `node scripts/check-policy.mjs` exits 0.
