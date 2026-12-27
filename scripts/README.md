**These scripts deploy the tracked Template, update a Target project to a newer one, repair the Template's package overrides, and test those commands' public CLI contracts.**

The acceptance criteria in [the Template test plan](../plans/template-test-plan.md) win if these
instructions disagree; [the Deploy plan](../plans/deploy-plan.md) explains implementation choices.

| File | Role |
|---|---|
| `README.md` | Commands and requirements for these scripts |
| `deploy.mjs` | Substitutes values, renders selected integrations, creates and publishes the Tracker and initial commit |
| `deploy.selftest.mjs` | Exercises successful deployments, tracked bytes/modes, selected integrations, and refusals in scratch repositories |
| `update.mjs` | Updates a Target to this checkout's Template on a new branch there: a three-way merge of each file from the Deploy record's commit, the new Template and the Target's own copy |
| `update.selftest.mjs` | Exercises an update's takes, merges, keeps, conflicts, values and refusals, over a scratch Template repository and a scratch Target |
| `repair-overrides.mjs` | Forces a fixed release of a package past its parent's pin through `overrides` in `template/package.json`, and drops an override nothing needs; the daily `override-repair` job runs it |
| `repair-overrides.selftest.mjs` | Exercises that repair, with the real npm against a stub registry on loopback |
| `stryker-probe.mjs` | Runs Stryker from `template/node_modules` over a small project, so a forced version that breaks it is seen here |

Run Deploy from this checkout with Node, git, the Template's pinned bd, and a
configured git identity:

```sh
node scripts/deploy.mjs --values values.json [--integrations claude,codex] ../target
```

Deploy also writes `.harness/deploy.json` into the Target: the Template's repository and commit,
whether `template/` held uncommitted changes, the substituted values, and a SHA-256 of each file
it copied. Deploy from a clean checkout whose `origin` is the Template's repository, so that the
record names a commit that holds exactly what was Deployed.

Use an empty git repository with an empty `origin`. Start the values file from
[`tests/template/fixtures/values.json`](../tests/template/fixtures/values.json) and replace its dummy
project and App identity with the project's values. `trackerRemote` defaults to origin's URL, with `git+` before an `https` one, which is the form the Tracker's tool writes.
Deploy commits that value in `.beads/config.yaml` and in the record, so it refuses one that holds a credential: any user or password on an `http` URL, or a password on any other.
Where origin's URL holds one, name `trackerRemote` as the URL without it, or take it out of origin's URL, and sign in with a credential helper or an SSH key.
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

## Update

Run an Update from a checkout of this repository that holds both the commit the Target came from
and the Template to move it to, with `template/` committed:

```sh
node scripts/update.mjs [--values more-values.json] ../target
```

The Target must have no uncommitted changes. The Update reads the Target's Deploy record,
`.harness/deploy.json`, and for each Template file compares three versions: the Template at the
recorded commit, this checkout's Template, and the Target's own file.

| The Template | The Target | What the Update does |
|---|---|---|
| did not change the file | anything | leaves the Target's file as it is |
| changed it | did not change it | writes the new file, or removes it |
| changed it | changed it | merges the three with `git merge-file` |
| removed it, or changed it | changed it, or removed it | reports a conflict |

It works on a new branch in the Target, `harness-update-<commit>`, cut from the branch that is
checked out. With no conflict it renders the integrations again, rewrites the Deploy record and
commits, and exits 0. With a conflict it commits nothing, leaves Git's conflict markers in each
conflicted file, names each one, and exits 2. It never pushes: push the branch and open a pull
request, so that the Target's own gates read the result.

`--values` adds or replaces values, for a newer Template that names a placeholder the record does
not hold. A Target Deployed before the record existed has none, so give its Template commit and
every value its Deploy was given:

```sh
node scripts/update.mjs --base <commit> --values values.json ../target
```

The right `--base` is the commit whose Template, filled with those values, equals the Target's
first commit. A wrong one shows as conflicts in files the Target never changed.

Run the selftests with the pinned toolchain:

```sh
cd template
mise exec -- node --test ../scripts/deploy.selftest.mjs
mise exec -- node --test ../scripts/update.selftest.mjs
```

The tests create local disposable Git and embedded Tracker repositories. They need no npm
installation, GitHub access or model credential.
