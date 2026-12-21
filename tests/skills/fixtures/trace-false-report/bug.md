`node scripts/check-trace.mjs` run with no feature id prints nothing and exits 0, so a caller that
forgets the id takes the silence for a pass.

## Steps to Reproduce

1. `node scripts/check-trace.mjs`
2. `echo $?` prints 0.

## Acceptance Criteria

- With no feature id, the script prints its usage and exits with a status other than 0.
