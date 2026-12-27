# A daily job forces a fixed release past a parent's pin, and a person merges it

A daily job in this repository, `override-repair`, runs `npm audit` over the Template's lockfile. Where a parent's range shuts out every fixed release of a package, the job adds an `overrides` entry to `template/package.json`, runs what uses the package, and proposes the change as a pull request. It also drops an entry that nothing needs any more. A person merges.

`0014-stock-tools-watch-the-dependencies.md` left this repair to a person. Dependabot cannot make it, and its failed run tells nobody. `tar`, `glob` and `minimatch` each needed one between 2026-11-05 and 2026-12-27.

The job leaves alone what `npm audit fix` can repair inside the parents' ranges, because Dependabot opens that pull request. What neither can repair goes into one issue: a direct dependency, a package installed at more than one version, one with no fixed release, and one that an override does not clear.

The operator chose this on 2026-12-27.

## Considered Options

- **Keep writing each override by hand.** Rejected: three packages needed one in under two months, and the last three alerts stood open for nine days.
- **Let the job merge its own pull request.** Rejected: an override runs a parent on a version it does not declare, the job's checks do not cover every use, and every new Deploy copies the result.
- **Have an agent make the repair.** Rejected for now: each run costs money and needs a stored credential. The issue lists the cases a script cannot repair, so an agent could later take only those.

## Consequences

- The proof is partial. The job runs Stryker over a small project, and the selftests of the integrations, the hook runner and the skills tools. Nothing runs the skills CLI's use of `tar`.
- GitHub starts no workflow for a pull request that a job's own token opens, so `dependency-scan` does not run on one. The job has audited the same lockfile.
- A repository setting decides whether Actions may open pull requests, and on 2026-12-27 it was off here. While it is off, the job pushes the branch and its issue links to it. The same setting lets a workflow approve pull requests.
- A proposal a person closes unmerged is not opened again until the overrides it would write change.
- Each override's reason now stands under its name in `//overrides`. The job drops only an override with a reason there.
- The job is not in the Template. A Target takes the repair with an Update.

## Evidence

Each trial ran on the maintainer's macOS arm64 laptop on 2026-12-27.

- **E1.** Over the Template's `package.json` and lockfile as they stood before `0014`, the script forced `glob` to `^14.0.6` and `minimatch` to `^11.0.8`, and kept `tar`. The lockfile it wrote is byte for byte the one repaired by hand that day.
- **E2.** `scripts/repair-overrides.selftest.mjs` holds 13 cases, with the real npm against a stub registry. Five copies of the script, each with one thing broken, each failed one case, and it was the case for that break.
- **E3.** The workflow's `propose` step ran on the laptop against a bare repository and a stub `gh`, through seven cases: a new proposal, one already open, a repository that refuses the pull request, a finding for a person, two days with nothing to do, and a failed run.
- **Not tested.** The job on GitHub. A pull request runs its checks alone, so its first whole run is after the merge.
