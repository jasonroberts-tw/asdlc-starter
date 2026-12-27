# Each Target turns on Dependabot security updates, and a pin takes the newest release

**Status:** `0014-stock-tools-watch-the-dependencies.md` removes the dependency gate that this record sets Dependabot beside. The rest of this record stands.

Each Target project turns on GitHub's Dependabot alerts and security updates, beside the dependency gate that `0003-scan-secrets-and-dependencies.md` chose. `INSTALL.md` step 9 has the two commands. Deploy cannot run them, because the setting belongs to the repository and needs a login that administers it. On the host, the Target's doctor warns while the updates are off or paused.

The gate and Dependabot do different jobs. The gate refuses a vulnerable version. Dependabot opens the pull request that removes it. `0010-a-harness-advisory-warns-for-seven-days.md` gives an advisory on the harness's own lockfile 7 days of warning before the gate refuses it. Without something that repairs the lockfile inside those days, the grace only delays the refusal.

The same call ends the two-week wait in the pin rule. Records `0003` and `0004` said that a tool's pin takes the newest release at least two weeks old. A pin now takes the newest release that is not a release candidate. The operator removed the wait on 2026-12-20. A Dependabot pull request takes a fixed release on the day it ships, so the two rules disagreed.

The operator accepted Dependabot on 2026-12-18, on condition of the test in E1.

## Considered Options

- **Keep `0003`'s rejection of Dependabot.** `0003` rejected it because a private repository has none of GitHub's security features without GitHub Advanced Security. For Dependabot alerts and security updates that is not so (E1). The other half of `0003`'s reason still holds: Dependabot does not run before a push, which is why the gate stays.
- **A Dependabot configuration file in the Template.** Not needed: security updates need no `.github/dependabot.yml`. A file would also turn on version updates, which open a pull request for every new release of every package.
- **Have Deploy turn it on.** Rejected: Deploy never calls GitHub, and the setting needs administration rights that the agents' App does not hold.
- **Keep the two-week wait, and exempt security releases.** Rejected by the operator, who removed the wait.

## Consequences

- A Target gets a pull request from `dependabot[bot]` when a harness package has a fixed release. The Target's own gates and review rule apply to that pull request as to any other.
- Dependabot raises an alert for each advisory that the Target's `osv-scanner.toml` accepts. Those have no fixed release, so they stay open until a person dismisses them: 7 of the 8 alerts in the trial (E1).
- Dependabot repairs only what has a fixed release that the dependency tree admits. An advisory that needs an `overrides` entry, as `tar` did in the Template, still needs a person.
- GitHub can pause security updates when Dependabot's pull requests go long untouched, and its answer then carries `"paused": true`. The doctor warns of that. I did not check the length of that spell.
- The doctor's probe runs on the host alone, because the App's token in the dev container cannot read the setting. A login without administration rights gets a skip, not a warning.
- With no wait, a pin can take a release on the day it ships, and so can a release that is later withdrawn. The lockfile's checksums still hold each tool to the bytes that were locked.
- No pin moved in this change. Each tool's pin is as it was.

## Evidence

- **E1.** On 2026-12-18, in a private Target repository on GitHub's free plan, two API calls turned on alerts and security updates. Dependabot raised 8 alerts at once. About 80 seconds later it opened a pull request that moved `semver` from 7.8.5 to 7.8.6, the release that fixes `GHSA-rfgr-cjwv-66j6`. The other 7 alerts were for advisories that `osv-scanner.toml` accepts.
- **E2.** On 2026-12-20, `gh api repos/<owner>/<repo>/automated-security-fixes` answered `{"enabled":true,"paused":false}` for a repository with the updates on, and `{"enabled":false,"paused":false}` for one with them off, each to a login that administers the repository.
- **E3.** `mise run doctor:selftest` holds 46 cases, 4 of them for this probe: on, off, paused, and a login that cannot read the setting.
- **Not tested.** What the endpoint answers to the App's token, and what it answers to a login with no administration rights. The probe treats a 403 or a 404 as "cannot read", from GitHub's documentation.
