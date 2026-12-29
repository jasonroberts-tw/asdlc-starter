# `scripts/`

**The programs `tasks.toml`, the git hooks and the dev container run: the gates, the hook runner,
and the steps that set a machine up and keep it matched to the repository.** Each opens with the
header `AGENTS.md` § Standing rules for prompts and gates gives it, and that header is the authority
on it: where a row here and a header disagree, the header wins and the row is corrected.

| File | What it is, or for a gate, what it refuses |
|---|---|
| `ai-review.mjs` | The AI review of a low-risk story, which `.github/workflows/ai-review.yml` runs: decides whether AI may review a change, runs the `spec-reviewer` agent on its text, and approves the reviewed commit as the reviewer App or lists the gaps. |
| `blind-agents.mjs` | Runs a story's `implementer` and `test-writer` each in a container of its own, so that neither can read the other's work: starts both after proving they are separate, waits for them, in one story or several, prints their traces, brings their commits onto the story's branch, gives both a changed specification, counts the rounds between them, and lists what each changed. |
| `blind-agents.selftest.mjs` | Holds `blind-agents.mjs` over a stub docker and a stub claude, with the separation broken in each way the script looks for. |
| `bootstrap.mjs` | Sets a machine up to work here, every step a program can run, in order, ending with the doctor (`mise run bootstrap`). It runs the product's own install, the task `product:install`, when the project defines one and its probe does not pass. |
| `check-beads.mjs` | The tracker gate: an open issue filed `discovered-from` another with no asset label, an issue type the rubric does not name, and an identifier that does not resolve here. |
| `check-design-approval.mjs` | The design-approval gate: refuses a story's specification whose cited GitHub review is not a person's approval of that text on this branch's pull request, and code beside a specification that is not approved. `--record` writes the operator's review into the specification. |
| `check-policy.mjs` | The policy gate: a record under `policy/` without its header, a constant without its `Means`, and a key two records define. |
| `check-secrets.mjs` | The secrets gate: a secret Betterleaks finds in a commit, the unpushed ones at pre-push and every one reachable from HEAD in CI. |
| `check-protected-tests.mjs` | The protected-tests gate: refuses a mistyped list line, a line out of path order, a listed test HEAD does not hold, and a test `origin/main` protects that the branch changed; reports each lifted line and each test the branch listed. |
| `check-risk-tier.mjs` | The risk tier of a change, `low` or `high`. With `--suggest` it gives one from the kind of change and its planned paths, for the operator to confirm or override. Given the issues of a branch, it compares the diff with the tier they confirmed, and names each rule that makes it `high`. |
| `check-trace.mjs` | The traceability of one feature, or of one story by its id: a criterion no story, test plan entry or tracked test names, and a story that cites no criterion and names no enabler. A test plan is read from the feature's spec and from each story's own specification. |
| `doctor.mjs` | Probes this machine's setup and changes nothing, one line per probe, each warn and fail naming its fix. It also holds the rule for which directories are package directories, which Bootstrap and the worktree setup follow, and runs the product's own probe, the task `product:probe`, when the project defines one. |
| `gh-as-app.mjs` | Opens a pull request as the agents' GitHub App from the host, so a person can approve it: runs `gh pr create` with the App's token, and no other `gh` command. |
| `git-hooks.mjs` | The git hook runner: runs each event's jobs from `git-hooks.yml`, installs the hooks, and runs `mise run gates` (the jobs a change touches) and `mise run gates:all` (every job). It keeps each job's whole output under `.scratch/git-hooks/`. It also installs the ref hook that makes Git refuse a write to `main` or `release` from a linked worktree, and refuses a push to either from one. |
| `github-app-token.mjs` | Mints the agents' GitHub App token for `git` and `gh` in the dev container and for `gh-as-app.mjs` on the host, and hands it out. |
| `hooks/` | The in-session hooks: the guards the CLI runs, and their selftest. |
| `new-worktree.sh` | Makes one worktree per agent task for a CLI with no worktree tool: a branch off `origin/main`, added locked, then set up by `setup-worktree.mjs`. |
| `render-integrations.mjs` | Renders the selected CLI integrations from `.harness/`, or compares them without writing. |
| `render-worktree-context.mjs` | Allocates a worktree's ports and renders its briefing, `.worktree/CONTEXT.md`. |
| `setup-worktree.mjs` | Sets up the worktree it runs in, as a session's first command there: names the branch `agent/<name>`, sets the App's bot account as the commit identity, copies the installed skills, renders the briefing and runs `npm ci` in each package directory (the root, and each other directory whose `package-lock.json` Git tracks). |
| `skill-sources.mjs` | Holds `policy/skill-sources.json` to its rules, and makes a machine's plugins and installed skills match it. |
| `template-origin.mjs` | Says whether the trunk holds a file as Deploy wrote it, by the Deploy record's digest, so a session can tell a defect of the Template from one of this project (`mise run template:origin <file>`). |
