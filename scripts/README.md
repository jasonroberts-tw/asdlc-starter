**These scripts deploy the tracked Template and test Deploy's public CLI contract.**

The acceptance criteria in [the Template test plan](../plans/template-test-plan.md) win if these
instructions disagree; [the Deploy plan](../plans/deploy-plan.md) explains implementation choices.

| File | Role |
|---|---|
| `README.md` | Commands and requirements for these scripts |
| `deploy.mjs` | Checks the Template's dependencies, substitutes values, renders selected integrations, creates and publishes the Tracker and initial commit |
| `deploy.selftest.mjs` | Exercises successful deployments, tracked bytes/modes, selected integrations, and refusals in scratch repositories |
| `advisory-expiry.mjs` | Refuses while an accepted advisory in the Template's `osv-scanner.toml` is 21 days or fewer from its `ignoreUntil` date; the Template's daily job runs it |
| `advisory-expiry.selftest.mjs` | Exercises that check's window, its pairing of dates with ids, and the files it reads, in scratch repositories |

Run Deploy from this checkout with Node, git, the Template's pinned bd and osv-scanner, and a
configured git identity:

```sh
node scripts/deploy.mjs --values values.json [--integrations claude,codex] [--skip-deps-check] ../target
```

Deploy first runs the Template's dependency gate over `template/`, which reads osv.dev. It refuses
a Template that gate refuses or cannot check, with the gate's findings, before it copies anything.
`--skip-deps-check` Deploys without the check.

Deploy also writes `.harness/deploy.json` into the Target: the Template's repository and commit,
whether `template/` held uncommitted changes, the substituted values, and a SHA-256 of each file
it copied. Deploy from a clean checkout whose `origin` is the Template's repository, so that the
record names a commit that holds exactly what was Deployed.

Use an empty git repository with an empty `origin`. Start the values file from
[`tests/template/fixtures/values.json`](../tests/template/fixtures/values.json) and replace its dummy
project and App identity with the project's values. `trackerRemote` defaults to origin's URL, with `git+` before an `https` one, which is the form the Tracker's tool writes.
`reviewMode` is `approval` when a person other than a pull request's author can approve it, and
`solo` when one operator opens and merges every pull request; Deploy refuses any other word.
The four App values (`githubAppId`, `githubAppInstallationId`, `githubAppBotLogin`,
`githubAppBotUserId`) are optional together. When all four are left out, Deploy writes them empty,
and the Target project makes its changes on the host under the operator's account.
Values are nonempty strings or safe integers; quotes, backslashes, line breaks and unresolved
placeholders are refused because substitution must preserve the surrounding Template formats.

Only tracked Template paths are copied, using their current working-tree bytes and index modes.
Stage new Template files before deploying. Deploy preserves existing work by refusing occupied
targets and origins. Validation failures leave the target untouched; failures after writing can
leave files or a published commit for inspection. Use a new empty target for another attempt.

Run the selftest with the pinned toolchain:

```sh
cd template
mise exec -- node --test ../scripts/deploy.selftest.mjs
```

The tests create local disposable Git and embedded Tracker repositories. They need no npm
installation, GitHub access or model credential.
