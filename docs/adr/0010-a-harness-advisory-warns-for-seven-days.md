# A Target's dependency gate warns of an advisory on the harness's own lockfile for seven days, then refuses it

**Status:** superseded by `0014-stock-tools-watch-the-dependencies.md`, which removes the gate and its grace.

In a Target project, `deps:check` no longer refuses an advisory on the root `package-lock.json` on the day osv.dev publishes it. It passes, with a warning that names the day the refusal starts, until 7 days have gone by since the advisory's publish date. Then it refuses, as before. The 7 is `depsHarnessAdvisoryGraceDays` in `template/policy/tool-settings.json`. An advisory on any other lockfile is refused at once. So is an advisory that carries no publish date.

The root lockfile holds the harness's packages. Deploy copied it from the Template, and no change made in the Target chose a version in it. An advisory on one of those packages is repaired in the Template. Yet it reached each Target as a refusal of every pull request, whatever the pull request changed. That happened three times in seven weeks: after advisories of 2026-10-23, of 2026-12-02 and of 2026-12-15. Each time, work in each Target stopped until someone repaired that Target's copy by hand.

The Template itself gets no grace. This repository's `template-deps` job and Deploy both run the gate with `--no-grace`, because the Template is where the repair is made. If the Template waited 7 days to hear, every Target would start to refuse on the day the Template first reported.

The operator made this call on 2026-12-18, against the recommendation of the report that put it, which was to keep the refusal and repair the Template faster.

## Considered Options

- **Keep refusing at once, and repair the Template sooner.** Rejected by the operator: the Template's daily job and its issue already do this, and a Target Deployed last month still turns red until someone repairs its copy by hand.
- **Never refuse on the root lockfile.** Rejected: nobody has to read a warning, so a harness package with a known flaw would stay in every Target.
- **Count the 7 days from the day the Target first saw the advisory.** Rejected: that needs stored state, and a Target would get longer by not looking.
- **Give the Template's own job and Deploy the same grace.** Rejected: the Template would hear 7 days late, and Deploy would copy a lockfile that refuses the Target's pull requests within days.
- **Also file an issue while the gate warns.** Rejected by the operator on 2026-12-20. The gate files none.

## Consequences

- A flaw that is being exploited, in a tool the agents run, stays installed in a Target for up to 7 days with only a warning.
- The warning is easy to miss on a developer's machine. The hook runner prints one line for a passing job, so the warning sits in that job's log. In GitHub Actions the gate also writes a warning annotation, which the pull request shows.
- A Target with no pull request in those 7 days first meets the advisory as a refusal.
- An advisory published long ago, whose affected range later widens to a version the harness holds, gets no grace, because its publish date is old.
- A Target still takes the Template's repair by hand. The update command of the report's decision E is not built.
- The gate now reads the policy, so a Target that takes the new script without the new key is refused, and the refusal names the key.
- A Target that puts its product's packages in the root `package.json` gets the grace for them too. `AGENTS.md` says the product lives in a directory of its own.

## Evidence

Each trial ran on the maintainer's macOS arm64 laptop on 2026-12-20, with osv-scanner 2.6.0.

- **E1.** osv-scanner's JSON output carries each advisory's `published` date. For semver 7.8.5 it gave `GHSA-rfgr-cjwv-66j6`, published `2026-12-15T21:16:58Z`.
- **E2.** Over a scratch repository whose root lockfile holds semver 7.8.5, the gate exited 0 and printed "published 2026-12-15; this gate refuses it from 2026-12-22". With `GITHUB_ACTIONS=true` it also printed a `::warning` line. With `--no-grace` it exited 1.
- **E3.** With the same lockfile copied to `app/`, the gate exited 1 for `app/package-lock.json` and printed the warning for the root.
- **E4.** `mise run deps:selftest` holds 18 cases, 9 of them new: inside the grace, on the day it ends, a product's lockfile, an advisory with no publish date, a grace of 0, what a run prints, and a policy without the key.
