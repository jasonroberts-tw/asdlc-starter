# ASDLC Starter

This repository maintains the Template, an agentic software development lifecycle (SDLC) harness
that Deploy puts into new Target projects. The Template keeps shared skills, agent prompts, and hook
declarations in [template/.harness](template/.harness/README.md). Command-line interface (CLI)
adapters render the integrations selected for a Target project.

## What the Template provides

Each entry says why a capability exists, which is the failure it stops when agents do real work in
a project. The file that implements a capability opens with a header naming that failure. Where the
header and this list disagree, the header wins.

### A delivery workflow with human gates

Every change moves on one of four tracks: feature, defect, small change or harness task. A feature
starts with `refine`, which writes its criteria and slices it into stories. The operator confirms both at
Gate 1. Each story then goes through `work` on a branch of its own. There `specify` writes the story's
design, and the operator approves it at Gate 2 with a review on the story's draft pull request. No
implementation code is written before Gate 2, because code built on an unapproved design is rebuilt when
the design moves. Each story is designed only when its turn comes, so it can use what the stories before
it taught. `review-feature` closes the feature after its last story. The other three tracks go straight to `work`, so a bug fix or a
refactor does not pay for steps it does not need.

### Specs that stay tied to their tests

Each feature has a Markdown spec under `docs/specs/`, holding numbered acceptance criteria, and each story
has a specification beside it, holding its contracts and test plan. `check-trace.mjs` reports each criterion that no story builds or no test checks. Without
that check, a feature with a gap would pass review, because the reviewer reads the stories rather
than the spec. `check-design-approval.mjs` asks GitHub, in CI, whether the operator's review of a
specification is real, because a session could write that approval itself. A test written from a test plan is listed by the commit that adds it, and
so is a test that reproduces a product defect. A listed test is protected once that commit has
merged. Until then its own branch may correct it, and the reviewer reads the change. A selftest of
the harness is never listed, because a fix to a guard changes its selftest. The edit hook refuses an edit to a protected test, because a
test changed until it passes proves nothing. An edit made through the shell gets past that hook,
so the `protected-tests:check` gate refuses, at pre-push and in CI, a branch that changed a test
still on the list. Only the operator lifts a protection, by deleting the test's line in a commit of
their own.

### Implementation without supervision

The `work` skill checks an issue's premise with the operator and claims it, then hands the
implementation to the `implementer` agent, or for a story to two agents. The `implementer` works test-first on the issue's track, runs the
gates and returns a report. It cannot ask a question while it works. So where a choice is a person's,
it stops and returns the question with its options, instead of picking an answer nobody made. The
session then reviews, integrates and closes the issue. The agent never opens a pull request, merges or
closes anything.

### Tests written blind to the code

An agent that writes a story's tests and then its code can misread a criterion once and put the mistake in
both, and the suite is green. So two agents take each story at the same time. The `implementer` writes the
code, and the `test-writer` writes the acceptance tests from the approved specification. Worktrees of one
repository share their commits, so `blind-agents.mjs` runs each agent in a container of its own, and
proves that neither can read the other's before it starts them. When the joined tests fail, the session
decides whether the code or the test broke the specification. It tells that agent the criterion and the results, and
never shows it the other's work. After a set number of rounds, or where the text can be read both ways, the
operator decides. One agent still writes both in a sweep of `fan-out-work`, and inside the dev container,
which has no Docker. The pull request says so.

### Review in a fresh context

The `spec-reviewer` agent checks a change against its spec without seeing the implementing session's
transcript. A reviewer who reads the implementer's reasoning inherits its blind spots. The agent
checks traceability, contracts, protected tests, fitness functions, and a mutation score of at
least 80%. It marks each gap blocking or minor. Only a blocking gap earns another review, and
after a set number of reviews the session stops and hands the open gaps to the operator. Without
that bound, a review loop spends its late rounds on wording and never ends. A statement that is
false is blocking, because an agent acts on what it reads. A minor gap in code or a test is fixed
with no further review. A minor gap in wording is listed in the pull request and left, because its
fix is new wording that nobody reviews. A gap outside the issue's scope is filed at once, or noted
on the issue that already carries it.

The `adversarial-verifier` agent tries to falsify each claim in a document by re-deriving it from
source. It reads a feature's intent before Gate 1 and a story's design before Gate 2, so the operator
confirms what a reviewer has already read, and a review cannot undo a gate after the fact. One
change gets one reviewer: the verifier reads a pull request only when no other review has read
the change. `AGENTS.md` also makes every agent re-derive any figure it states and cite where it came
from, because a count taken from memory or an issue title is often stale.

### Skills for diagnosis and adoption

The `root-cause` skill makes an agent reproduce a failure and find its cause before changing
anything. A fix aimed at a guess can turn a check green and leave the cause in place. The skill
stops the agent after a set number of failed fixes, so the agent reports back instead of piling up
guesses. The `should-i-adopt` skill assesses a proposed tool or practice against the project's
rules, with trials in Docker. It asks for the problem first, because a candidate that solves no
named problem is all cost. It ends with a proposed decision record, because adopting is a person's
choice.

### Isolated worktrees for parallel agents

Each agent task gets its own git worktree, on an `agent/<issue id>-<slug>` branch cut from
`origin/main`. Claude Code makes its own worktrees, and removes one once its agent finishes with
nothing changed. For Codex, Copilot and OpenCode, which have no worktree tool, `new-worktree.sh`
makes the worktree and adds it locked, so git itself refuses to remove or prune it until someone
unlocks it. Either way, the first command in a worktree is `setup-worktree.mjs`. It names the
branch for its issue, and it sets the GitHub App's bot account as that worktree's commit identity,
so an agent's commit is told from the operator's by its author. It also reserves a pair of ports,
installs the packages and writes a briefing to `.worktree/CONTEXT.md`. A guard refuses every
other command in a worktree until that script has run. The briefing tells
the agent that other agents are editing the
repository at the same time. So the agent prefers additive changes, and it stops on a rebase
conflict it did not expect. The `fan-out-work` skill splits the ready queue into lanes by the files
each issue touches, so two lanes never rewrite the same lines. It writes that split down before it
claims anything, and the written list locks the sweep. In a sweep of stories it writes each design first
and stops, so the operator can review them in one sitting, and each story keeps a pull request of its own. An issue found during the sweep waits in the
queue, and a second sweep starts only when the operator asks, because a sweep that takes on what it
finds has no end. Before it pushes, the `open-pr` skill
test-merges the branch against each open pull request that touches the same files. It then watches
the checks, fixes a failing one a bounded number of times, waits for a person's review and the merge,
and after the merge removes the worktree and brings the primary checkout's `main` up to date,
because the next session reads its skills from there.

### Guards that hold when a prompt is forgotten

A prompt is advice, so hooks enforce the rules that matter most. Worktrees share one
object store and one trunk, which means a `git gc` or a push to `main` from one worktree lands on
work its agent cannot see. Git itself refuses a write or a push to `main` or `release` from a
worktree. The hook runner installs a hook that Git runs before every ref write, so the refusal does
not depend on how the command is spelt. `guard-git.mjs` reads a command's text, and refuses what no
ref hook sees, such as a `git gc` in a worktree. It also refuses a
`gh pr create` that does not name `main` as its base, because GitHub's default branch is a setting
the repository cannot read. `guard-unprovisioned-worktree.mjs` refuses work in a worktree until the
setup script has run there, because that worktree has no briefing yet. `block-generated-edit.mjs` refuses hand edits
to generated files, because the generator's next run silently reverts them. `guard-delivery.mjs`
enforces protected tests and Gate 2. `AGENTS.md` tells an agent not to retry a refused command in
another form, because each workaround gets past a judgement the session cannot overrule.

### The same checks at four speeds

Gates run at four tiers: in-session hooks in milliseconds, pre-commit in seconds, pre-push in tens
of seconds, and continuous integration (CI) in minutes. The fast tiers give an agent feedback while
the change is still cheap to fix. A slower tier never trusts a faster one, and CI binds every pull
request and every push to `main`. A pre-push job can be scoped by a glob of the files it reads, so a
push skips the gates its change could not break. Every gate has a selftest that breaks one thing per
case and checks that the gate fails for that reason. Without a selftest, a gate can lose a rule and
still pass. Every gate's header names the failure it prevents, because a gate whose header says only
what it checks is the one the next person weakens to get a push through.

### Secret and dependency scanning

The secrets gate runs Betterleaks over commits rather than over the working tree. A token committed
and then deleted in the next commit still reaches origin in the history, where anyone who can clone
reads it until it is revoked. The dependency gate runs osv-scanner over every tracked lockfile,
against the osv.dev advisory database. osv-scanner reads Python, Go and other ecosystems' lockfiles,
whereas `npm audit` reads only `package-lock.json`. Both gates run at pre-push and in CI. A private
GitHub repository gets neither check from GitHub without Advanced Security, and GitHub's checks do
not run before a push. Decision records [0003](docs/adr/0003-scan-secrets-and-dependencies.md)
and [0004](docs/adr/0004-scan-secrets-with-betterleaks.md) explain the choice of tools.

An advisory on the harness's own lockfile, the root `package-lock.json`, is repaired in the
Template and not in the Target. So in a Target the dependency gate warns of it for 7 days from its
publish date, and refuses it after that. An advisory on any other lockfile is refused at once.
This repository's own job and Deploy give no grace. Decision record
[0010](docs/adr/0010-a-harness-advisory-warns-for-seven-days.md) has the reasons. Inside those
7 days the repair is meant to arrive as a pull request: each Target turns on Dependabot security
updates ([INSTALL.md](INSTALL.md), step 9), and its doctor warns while they are off. Decision
record [0011](docs/adr/0011-a-target-turns-on-dependabot-security-updates.md) has that choice, and
the end of the two-week wait on a tool's pin.

### A shared Tracker for all work

Every task is an issue in the Tracker, a beads (`bd`) database shared through origin. `bd ready` is
the one queue, so work does not scatter across Markdown checklists and session to-do lists. Deploy
creates the Tracker once, and Bootstrap only hydrates it on each machine. If Bootstrap created a
Tracker whenever it found none, two machines that Bootstrap a new project would each create one, and
the two would diverge. An agent that finds a problem mid-task files it with labels for the kinds of
file it would change. A repeat finding raises a count label on the existing issue instead of filing
a second one, so the Tracker shows how often a cost recurs.

### Bootstrap and the doctor

`mise run bootstrap` brings a machine to a working state in one command. It installs the tools
pinned in `mise.toml`, runs `npm ci` in each package directory whose lockfile changed, installs the git hooks, hydrates the
Tracker and syncs outside skills. A Target declares what its product needs beyond that: a task
named `product:install`, which Bootstrap runs when the task `product:probe` does not pass, and a
list of system packages, `devcontainerSystemPackages`, which the dev container's image installs. Each step checks first, so a second run is cheap. Bootstrap ends
with the doctor, which probes the machine without changing it and names the fix for each problem it
finds. Without the doctor, a Bootstrap step skipped on one machine fails later, mid-task, with an
error that does not name the step. Every tool is pinned in `mise.toml` and `mise.lock`, so every
machine and CI run the same versions.

### A dev container that acts as a GitHub App

The dev container makes its own clone, installs the same pinned tools and runs Bootstrap at every
start. Inside the container, `git` and `gh` use a GitHub App token scoped to the one repository. So
an agent's commits and pull requests carry the App's bot identity rather than the operator's
account. The token is replaced before its hour runs out, so a long session does not lose push access
partway through. The credential helper answers only for github.com, so the token never reaches
another host. Feature work needs the App, because the operator approves each story's design by reviewing
a pull request the App opened. A Target project Deployed without an App still gets the container, but its work is
pushed from the host.

A session on the host runs `gh` as the operator, and GitHub lets nobody approve their own pull
request. So on the host a session opens its pull request with `scripts/gh-as-app.mjs`, which runs
`gh pr create` with the App's token and no other `gh` command. The App is then the author, and the
operator can approve it. The script reads the App's key from the directory the container mounts.

### One harness source for Claude Code, Codex, GitHub Copilot and OpenCode

Skills, agents and hook declarations live once, under `.harness/`. `render-integrations.mjs` renders
them into each tool's native format. Claude Code gets `.claude/`. Codex gets `.codex/` with
`.agents/skills/`. GitHub Copilot gets `.github/skills/`, `.github/agents/` and
`.github/hooks/harness.json`, which both Copilot CLI and Copilot in VS Code read. OpenCode gets
`.opencode/skills/`, `.opencode/agents/` and, for OpenCode 1 and OpenCode 2 each, a plugin that runs
the same hook scripts. A team can use any of the tools, or several, without keeping copies of the
rules that drift apart. The renderer records which files it owns. It refuses to overwrite a local
edit to a generated file, so rendering cannot silently discard someone's change. Its `--check` flag
reports drift without writing.

### Rules with one home, and constants with their reasons

Each rule an agent follows lives in exactly one tracked file: `AGENTS.md`, a skill, an agent
definition, or the header of the gate that enforces it. A rule with two homes has one that is stale.
Every constant a prompt or a tool reads lives under a key in `policy/`, with a sibling field saying
what the value decides. `check:policy` refuses a constant without that field, and a key that two
records define. Each prompt has a word budget in `policy/prompt-budgets.json`, because every session
pays for every word, and prompts grow one reasonable sentence at a time. `citations:check` fails
when a `file.md § "Heading"` pointer stops resolving, because a renamed heading leaves pointers that
still look authoritative.

### Outside skills, admitted behind checks

Good skills are published outside the project, and the only other way to use one is to keep an
adapted copy up to date by hand. That is why a Target project can load Claude Code plugins and
published skills that `policy/skill-sources.json` pins. An admitted skill loads word for word into
every session on every machine, and nobody in the project can edit it. So the `add-skill` skill
admits one only at a full commit, and only after three checks: a scan of its commands, a read by
the read-only `skill-assessor` agent against the project's rules, and the skills.sh security audit.
The operator decides each finding. Each sync re-reads the audit and removes a skill whose audit gets
worse.

## Deploy, test and render

Deploy the Template, substitute project values, create its Tracker, and publish its initial commit
to an empty origin:

```sh
node scripts/deploy.mjs --values values.json ../target-project
```

To have an agent walk you through it, including the GitHub repository and App, point it at
[INSTALL.md](INSTALL.md).

The Target must be an empty git repository with an empty `origin`. Deploy needs Node, git, a git
identity, and the Template's pinned bd and osv-scanner. It installs no npm packages. Before it
copies anything, Deploy runs the Template's dependency gate, and refuses a Template that gate
refuses, because the Target's first pull request would fail the same gate. Repair the Template's
lockfile then, or pass `--skip-deps-check` to Deploy it as it is. Add
`--integrations codex`, `--integrations copilot`, `--integrations opencode` or a list such as
`--integrations claude,copilot`
to select the integrations; Claude is the default. To bring a Target to a newer Template later,
run `node scripts/update.mjs ../target`: it merges each Template file with the Target's own copy
on a new branch there, and leaves any conflict for a person
([scripts/README.md](scripts/README.md#update)). See [Deploy's contract](plans/template-test-plan.md#what-the-template-test-requires-of-deploy)
for the values file and [implementation notes](plans/deploy-plan.md) for failure handling.

Run the complete container test or its credential-free negative controls with PowerShell:

```powershell
pwsh -NoProfile -File tests/template/run.ps1
pwsh -NoProfile -File tests/template/run.ps1 -Selftest
```

The test builds the Template image, deploys to Alice, clones into Bob, runs Bootstrap, CI gates and
guard probes, then runs the Canary and issue-to-merge workflow when a model credential is set.
Without one, the summary explicitly skips both agent steps. Use `-RequireAgent` for a run that must
include them. [Test instructions](tests/template/README.md) cover credentials, limits, `-Ref`,
`-NoCache`, and saved artifacts. [The test plan](plans/template-test-plan.md) defines acceptance.

Run the Skill evaluations, which check that an agent follows each of the Template's skills, or their
free checks alone:

```powershell
pwsh -NoProfile -File tests/skills/run.ps1
pwsh -NoProfile -File tests/skills/run.ps1 -Selftest
```

Every case is a paid model run on the account Claude Code is signed in to. `-Smoke` runs one case
for each skill, and `-Skill <name>` runs one skill's cases. [Evaluation instructions](tests/skills/README.md)
cover the cases, what they cost and what they leave out, and
[decision record 0012](docs/adr/0012-skill-evaluations-run-through-claude-plugin-eval.md) has the
reasons.

To render integrations for an existing project that already has the common Template files:

```sh
node template/scripts/render-integrations.mjs --integrations claude ../target-project
node template/scripts/render-integrations.mjs --integrations codex ../target-project
node template/scripts/render-integrations.mjs --integrations claude,codex ../target-project
node template/scripts/render-integrations.mjs --integrations claude,copilot ../target-project
node template/scripts/render-integrations.mjs --integrations opencode ../target-project
```

Choose one command. Claude is the default when `--integrations` is omitted. The Target directory
must already exist. The renderer writes integration files and an ownership manifest, preserves
conflicting local files, and supports `--check` with the same selection to verify output without
writing. From a deployed Target project, invoke `node scripts/render-integrations.mjs` instead.

Codex uses `.codex/` for configuration and agents, and `.agents/skills/` for skill discovery.
GitHub Copilot uses `.github/skills/`, `.github/agents/` and `.github/hooks/harness.json`, in Copilot
CLI and in VS Code, and reads `AGENTS.md` itself. OpenCode uses `.opencode/skills/` and
`.opencode/agents/`, and reads `AGENTS.md` itself. It runs no hook commands, so a plugin runs the
hook scripts before its tool calls: `.opencode/plugins/harness.js` in OpenCode 1, and
`.opencode/plugins/harness-v2/` in OpenCode 2. None of Codex, Copilot and OpenCode has a worktree
tool, so their workflows run the shared worktree script, and every CLI's worktree is finished by
the same setup script. See the
[source and format guide](template/.harness/README.md) for details.

Run the adapter tests with `mise run integrations:selftest` from `template/`, after installing the
Template's npm dependencies and trusting its mise configuration.
