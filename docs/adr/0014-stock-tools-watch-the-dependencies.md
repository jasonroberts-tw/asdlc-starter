# Stock tools watch the dependencies, and the dependency gate goes

**Status:** `0015-a-daily-job-forces-a-pinned-package.md` has a daily job write the `overrides` entries this record leaves to a person, and run Stryker on them. The rest of this record stands.

The Template drops `deps:check`, the gate that ran osv-scanner over every tracked lockfile at pre-push and in CI. Two outside tools take its place. Google's osv-scanner action runs on each pull request, and fails it only for a vulnerability the pull request adds. Dependabot reports an advisory on a package already on `main`, and opens the pull request that repairs it. The Template holds one workflow file that calls the action, and no scanner code of its own.

The gate's 7-day grace (`0010-a-harness-advisory-warns-for-seven-days.md`), the Template's `osv-scanner.toml`, the check for an accepted advisory about to expire, the daily `template-deps` job with its issue, and Deploy's refusal of a Template the gate refuses all go too. Each was there to manage the gate.

The gate read the whole lockfile, so it judged a pull request by advisories the pull request had nothing to do with. By 2026-12-27 the two Targets had six failed CI runs that were not Dependabot's own jobs. The gate caused all six (E1). In five, the change under test had not brought in the vulnerable package. The sixth was a real catch: an import of product code with 26 vulnerable packages.

Dependabot cannot move a package past a version its parent pins. The Template repairs such a package with an `overrides` entry in `package.json`, and the `//overrides` key beside it says why each entry is there. `glob` and `minimatch` get one now, which clears the three alerts open on this repository. Their advisories had been accepted instead, until Stryker admitted a fixed release, and its newest release on 2026-12-27, 10.2.0, still does not.

The operator chose this on 2026-12-27.

## Considered Options

- **Dependabot alone.** Rejected: it reads the default branch, so the import with 26 vulnerable packages would have merged with nothing to say so.
- **GitHub's dependency review action.** Rejected: on a private repository it needs a GitHub Advanced Security licence, and one of the two Targets is private.
- **`npm audit`.** Rejected, as in `0003-scan-secrets-and-dependencies.md`: it reads npm's lockfile alone, and a Target holds pnpm's and uv's.
- **Keep the gate, and compare it with `main` ourselves.** Rejected: Google's action already does that, and the Template would go on maintaining a scanner.

## Consequences

- An advisory on a package already on `main` blocks nothing. It stays until somebody acts on Dependabot's alert or pull request. On 2026-12-27 one Target's repair of `parse5`, rated high, had waited four days.
- Dependabot can be slower than the gate was. Its alert for that `parse5` advisory came about two days after GitHub reviewed the advisory. The gate refused it here within two hours, because a push happened to run it.
- Nothing checks a dependency before a push, and nothing checks a push made straight to `main`.
- Deploy can copy a lockfile with a known vulnerability. The Target hears of it from Dependabot, once a person has turned that on (`INSTALL.md` step 9).
- The scan's check, `dependencies / osv-scan`, holds a merge only where `main`'s ruleset requires it. `INSTALL.md` step 8 asks for that. A Target Deployed earlier needs its ruleset changed by hand, and the doctor does not ask.
- An `overrides` entry runs a parent on a major version it does not declare. Nothing in the Template's own checks runs Stryker, so a later break there would show first in a Target.
- An Update removes the gate from a Target. A Target that changed its `osv-scanner.toml` gets a conflict on that file. The action still reads such a file, so a Target may keep one.
- The Template's daily job no longer opens an issue. Dependabot's alerts on this repository take its place.

## Evidence

Each trial ran on the maintainer's macOS arm64 laptop on 2026-12-27.

- **E1.** `gh run list --status failure` over both Targets, and the log of each failed run. Of ten failed runs, four were Dependabot's own jobs, and the other six failed at the step that ran `deps:check`. The run of 2026-12-24 was for a branch that changed two text files.
- **E2.** The image of Google's action, v2.8.1, scanned four copies of the Template's lockfile in Docker, and its reporter compared pairs of the results. The old lockfile against itself, which holds four advisories, passed. The old one against a copy with semver 7.8.5 failed and named `GHSA-rfgr-cjwv-66j6` alone. The old one against the repaired one passed. The repaired one against the old one failed and named all four.
- **E3.** With the overrides, `npm audit` over the Template's lockfile reports 0 vulnerabilities, and osv-scanner 2.6.0 with no accepted advisory reports none.
- **E4.** In a scratch project installed from the Template's own lockfile, Stryker 10.0.0 with its tap runner ran on Node 24.21.0 with minimatch 11.0.28 and glob 14.0.9. It found the test file by its glob, and killed 7 of 7 mutants.
- **E5.** Dependabot's log of 2026-12-21 for `glob` ends in `security_update_not_possible`, because `@stryker-mutator/tap-runner@10.0.0` requires `glob@~13.0.0`.
- **Not tested.** The action in a private repository. Its upload to code scanning is off in the workflow, because that needs a licence there.
