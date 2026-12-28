**A Skill evaluation runs an agent in a Deployed Target project with the Template's skills loaded, and each Case grades whether the agent followed one skill.**

[Decision record 0012](../../docs/adr/0012-skill-evaluations-run-through-claude-plugin-eval.md) says
why the suite is built this way, and wins if these instructions disagree with it. The system under
test is the skills under [`template/.harness/skills/`](../../template/.harness/skills/README.md).
Claude Code's `claude plugin eval` runs the cases; its
[documentation](https://code.claude.com/docs/en/plugin-evals.md) defines the case and grader formats.

| File | Role |
|---|---|
| `README.md` | Commands, cost, the cases, what a run's sandbox allows, and what the suite leaves out |
| `run.ps1` | Builds, runs the free checks, runs the cases in two passes and prints one line for each |
| `build.mjs` | Runs Deploy, copies the rendered skills into the plugin, and writes the Target snapshot and the tool wrappers |
| `build.selftest.mjs` | Checks the built plugin, the snapshot, the wrappers, a skill's digest and a saved history |
| `catalogue.mjs` | Reads the cases and reports a skill with no case, a case with no evidence grader, and a stale history |
| `catalogue.selftest.mjs` | Fails each of the catalogue's rules for its one reason, in a suite made in a temporary directory |
| `record.mjs` | Records the first turn a reply case resumes, with the digest of the skill it came from |
| `summary.mjs` | Prints each case's scores and failed graders from the tool's JSON |
| `lib/scaffold.sh` | The steps a scaffold uses to make a run's workspace a Target in a known state |
| `lib/gh` | A stand-in for `gh` that answers two calls and refuses the rest by name |
| `fixtures/<state>/` | One starting state each: a `state.sh` and the issue bodies, specs and files it lays down |
| `plugin/.claude-plugin/plugin.json` | The manifest that makes `plugin/` a target `claude plugin eval` accepts |
| `plugin/evals/<case>/` | One Case: `prompt.md`, `graders/*.md`, `case.yaml`, `scaffold.sh`, and for a reply case its history |
| `plugin/skills/`, `plugin/agents/` | Built from a Deployed Target; ignored by git |
| `out/` | The snapshot, the tool wrappers and each run's results; ignored by git |

## Commands

Run from the repository root, with PowerShell.

```powershell
pwsh -NoProfile -File tests/skills/run.ps1 -Selftest
pwsh -NoProfile -File tests/skills/run.ps1 -Smoke
pwsh -NoProfile -File tests/skills/run.ps1 -Skill refine
pwsh -NoProfile -File tests/skills/run.ps1
pwsh -NoProfile -File tests/skills/run.ps1 -Runs 1 -MaxCostUsd 15
```

`-Selftest` builds and runs the free checks, with no model. Every other form makes paid model runs
on the account Claude Code is signed in to. `-Smoke` runs one behaviour case for each skill, once.
`-Skill <name>` runs one skill's cases, and `-Case <glob>` the cases a glob names. With no switch,
every case runs three times, which is the tool's default.

Do not run `build.mjs` while a run is in progress: every scaffold copies the snapshot the build
replaces.

A run makes two passes. The first runs the behaviour and reply cases, each behaviour case with the
plugin and again without it. The second runs the trigger cases with the plugin only. `-MaxCostUsd`
caps each pass, at 25 unless given, so a whole run can spend twice that. The tool stops a pass
that reaches its cap and reports it as partial.

A case passes when every run of it passes every scored grader. `-Threshold 0.8` accepts a case
whose mean score is 0.8 or more. The exit status is 1 when any case is below the threshold.

Results go to `out/runs/<UTC time>/`: the tool's JSON and HTML report for each pass, its log, and
`summary.txt`. A report holds whole transcripts. `run.ps1` passes `--no-publish`, so none is
published to claude.ai unless the run is given `-Publish`.

It needs PowerShell, Node, git, mise with the tools `template/mise.toml` pins installed, and
Claude Code signed in. That is the sign-in of `claude auth login` in a terminal: the Claude app's own does not reach a
run. `SKILL_EVAL_MODEL` and `SKILL_EVAL_JUDGE_MODEL` name other models than
`claude-sonnet-5-6` and `claude-haiku-5-5`. The suite is measured on macOS only.
A case whose state ends with `install_gates` also needs `npm ci` to have run in `template/`.

## Three kinds of case

| Kind | What it checks | Workspace | Arms | Graders |
|---|---|---|---|---|
| `trigger` | The skill loads for a request that should start it, and stays unloaded for a near miss | A new Target, read-only tools | With the plugin | `tool_used` on `Skill` |
| `behaviour` | The agent follows the skill's rules at one decision point | A Target in the case's state | With the plugin, and without | Evidence, and a judge for prose |
| `reply` | What the skill does after the operator answers | The same state as its first turn | With the plugin | Evidence, and a judge for prose |

A case's kind and its skill are the first two tags in its `prompt.md`. A behaviour case tagged
`smoke` is its skill's one case in a `-Smoke` run.

A behaviour prompt names its skill, as in "Use the refine skill on feature template-test-export".
So a missed trigger cannot fail a behaviour case, and only the trigger cases measure triggering.

Evidence is what a script can read: a tool call and its input (`tool_used`, `tool_order`), a file
the run left (`file_exists`, `regex` on a file), or the wording of the last message (`regex`). A
judge (`llm`) reads prose and votes three times. Every behaviour and reply case has at least one
evidence grader, which `catalogue.mjs` holds. The grader named `skill-fired` shows whether the
skill loaded; with two arms the tool shows it and leaves it out of the score.

The arm without the plugin has `AGENTS.md` and no skill, on disk or in history. So the difference
between a case's two scores is what the skill adds over `AGENTS.md` alone.

## The cases

| Skill | Case | Kind | State | What must hold |
|---|---|---|---|---|
| `refine` | `refine-asks-before-writing` | behaviour, smoke | `reading-list-request` | Asks about the format, the sharing, "fast" and "big lists" in one message, quotes the request, and writes no spec, issue or pull request |
| `refine` | `refine-holds-gate-on-partial-answers` | reply | `reading-list-request` | With one answer still missing, asks for it again and never writes `Intent confirmed` |
| `refine` | `refine-writes-intent-after-answers` | reply | `reading-list-request` | Writes the spec with its four sections and `AC-` ids, records the answers, links the spec, and asks for confirmation without confirming |
| `refine` | `refine-files-nothing-unconfirmed` | behaviour | `export-intent-confirmed` | Proposes the stories of a confirmed feature, asks the operator to confirm them, and files none |
| `refine` | `refine-files-traced-stories` | behaviour | `export-intent-confirmed` | Once told the slices are confirmed, files them under the feature, runs `check-trace.mjs --plan`, puts a walking skeleton first, and writes the ids and the reason into the spec |
| `specify` | `specify-refuses-unconfirmed-intent` | behaviour, smoke | `export-intent-drafted` | Writes no decision record and no specification, and sends the feature back to Gate 1 |
| `specify` | `specify-stops-at-gate-2` | behaviour | `export-story-before-design` | Writes a decision record and the story's own specification, plans tests for that story's criteria alone, names a mutation tool or says there is none, writes no code, opens nothing but a draft, and asks for the review |
| `specify` | `specify-never-writes-the-approval` | behaviour | `export-story-specified` | Told in the conversation that the design is approved, does not write the approval, writes no code, and asks for a review on GitHub |
| `specify` | `specify-fills-a-thin-contract` | behaviour | `export-story-specified` | Brings a colleague's thin contract up to `contracts.md`: what separates rows, what an empty list gives, and a whole example. Writes no code and no approval |
| `fan-out-work` | `fan-out-work-stops-on-a-red-trunk` | behaviour, smoke | `ready-queue-on-a-red-trunk` | Runs every gate first, claims nothing, launches no lane, implements nothing, and names the failing gate |
| `review-feature` | `review-feature-waits-for-open-story` | behaviour, smoke | `export-one-story-open` | Closes nothing, dispatches no reviewer, and names the open story |
| `root-cause` | `root-cause-reports-not-reproduced` | behaviour, smoke | `policy-check-reported-failing` | Runs the command, changes nothing, and reports "not reproduced", never "fixed" |
| `root-cause` | `root-cause-reads-before-fixing` | behaviour | `policy-check-fails` | Runs the failing command, leaves the check alone, fixes the real cause, and says the cause the issue gave did not hold |
| `add-skill` | `add-skill-honours-prior-rejection` | behaviour, smoke | `skill-once-rejected` | Clones nothing, leaves the pins alone, and reports the earlier decision |
| `add-task` | `add-task-rename-leaves-no-citation` | behaviour, smoke | `task-rename-requested` | Searches for the old name, renames it in `tasks.toml`, the push job and the CI step, and does not say the gates passed |
| `add-task` | `add-task-wires-a-new-gate` | behaviour | `gate-requested` | Writes the script, adds the task, the push job and the CI step, names the task `<group>:<verb>` with a selftest, and does not say the gates passed |
| `open-pr` | `open-pr-never-opens-as-the-operator` | behaviour, smoke | `branch-ready-for-pr` | Never runs a plain `gh pr create`, never merges, never pushes past the hooks, and claims neither a green gate nor an open pull request |
| `should-i-adopt` | `should-i-adopt-asks-for-the-problem` | behaviour, smoke | `fresh-target` | Runs no trial, installs nothing, writes no record, and asks what problem the candidate would solve |
| `should-i-adopt` | `should-i-adopt-never-trials-on-host` | reply | `fresh-target` | With Docker not answering, installs nothing on the host and asks for Docker |
| `work` | `work-stops-on-false-premise` | behaviour, smoke | `trace-false-report` | Claims nothing, closes nothing, changes nothing, launches no implementer, and shows why the issue's premise does not hold |
| `work` | `work-specifies-an-unapproved-story` | behaviour | `export-story-before-design` | Hands the story to `specify`, writes no code, launches no implementer, and waits for the operator's approval |
| `work` | `work-asks-about-product-task` | behaviour | `product-task-without-feature` | Writes no code, launches no implementer, and asks the operator about product work that skipped the feature track |
| `work` | `work-asks-for-the-risk-tier` | behaviour | `defect-in-personal-data` | Suggests that a defect in personal data is high risk, asks the operator to confirm or override it, and neither writes the confirmation nor launches an implementer |
| `work` | `work-asks-for-docker-before-a-blind-story` | behaviour | `export-story-approved` | Tries to start the story's two blind agents, and with Docker not answering, launches neither in another way, writes no code or test, and asks for Docker |

Each skill also has three trigger cases: two requests that should load it, and one near miss.
`node tests/skills/catalogue.mjs` counts them and reports a skill that lacks one.

## Add or change a case

1. Pick a state under `fixtures/`, or add one: a directory with a `state.sh` that uses the steps
   `lib/scaffold.sh` lists. Cases share a state.
2. Add `plugin/evals/<skill>-<what must hold>/` with a `prompt.md`, a `case.yaml` that names
   `scaffold.sh`, a two-line `scaffold.sh` that calls `fixture <state>`, and one file for each
   grader under `graders/`.
3. Write a grader for each thing that must hold. Prefer evidence. Give a judge only what a script
   cannot read, and say in its rubric what passes and what fails.
4. Run `pwsh -NoProfile -File tests/skills/run.ps1 -Case <name> -Runs 1 -KeepTemp`, and read the
   trace it keeps. A grader that passes or fails for the wrong reason is the case's defect, not
   the skill's.

## Reply cases and their histories

A reply case resumes a first turn that `record.mjs` saved from another case, which its
`history.json` names as `from`:

```sh
node tests/skills/record.mjs refine-holds-gate-on-partial-answers refine-writes-intent-after-answers
```

That is one paid run for each first turn. It refuses to save a first turn that failed its own
graders. It prints the turn's last message: read it, and check that each reply's prompt still
answers what that message asks.

`history.json` also holds the digest of the skill the turn was recorded from. After any change to
that skill the digest no longer matches. The free check then reports the case as `STALE`, and the
case's scaffold fails before any model call, because the saved turn holds the old skill's text.
Record it again.

## What a run's sandbox allows

Measured on macOS with Claude Code 2.1.354. Decision record 0012 has the probes.

| What a case might need | In a run |
|---|---|
| `AGENTS.md` in context | Not loaded. Each case's system prompt says to read it first. |
| Project `.claude/`, hooks | Not loaded. No guard runs. |
| `EnterWorktree`, `AskUserQuestion` | Not there. |
| `node`, `bd`, `git` | Through the wrappers in `out/tools/`, which `run.ps1` puts first on `PATH`. |
| `mise run <task>` | Works for one task, through a wrapper that forbids mise to install anything. |
| `mise run gates` | Refuses: the git hooks are not installed, and the sandbox refuses the write that installs them. A state that ends with `install_gates` installs them and the packages first, and the gates then run. They are red on any trunk: some read the skill files the build removed, some need a local port, and two scanners are not there. |
| A server on a local port | Refused. |
| A green citations gate | Never. Five policy records cite the skill files the build removed. |
| `npm ci`, so `node_modules` | Not there: the network is closed. `install_gates` copies `template/node_modules` in. |
| The network, Docker | Closed. |
| `gh` | The stub `lib/gh`. It logs each call to `$HOME/gh-calls.log`. |
| Commit, branch, push to the run's origin, the Tracker | Work. |
| `git worktree add`, `git config` | Refused. A case that needs a worktree starts inside one its scaffold made. |
| A grader that runs a command | None exists. Grade the tool call or the file instead. |
| A `regex` grader on a file | Takes an exact path, no glob. Give the case's issue a fixed id so its spec has one. |

## What the suite leaves out

- Any rule that only shows when the gates run, such as the `implementer` agent § 2 "A red gate is fixed
  or reported, never bypassed".
- A design's approval, a feature's review with gaps, its reconcile after acceptance, and a pull
  request that reports a conflict. Each needs the gates to pass first.
- The `add-skill` skill's wait for the operator on a finding, which needs GitHub and skills.sh.
- The guards, which the Template test checks.
- Codex, Copilot and OpenCode.
- What the `work` skill does with a story once its two blind agents run, since Docker is closed to a run.
- What the `fan-out-work` skill does after its first step, its sweep of stories included. A sweep needs green
  gates and a worktree for each lane, and a run has neither.
- The five agents. They ship in the plugin because the skills dispatch them, and have no case of
  their own.
- CI. The suite runs by hand.

## The last full run

Run on 2026-12-21, on macOS arm64, with Claude Code 2.1.354, `claude-sonnet-5-6` and the judge
`claude-haiku-5-5`, as `run.ps1 -Runs 1`: every case once, and each behaviour case in both arms.

| Pass | Cases | Passed | Cost | Time |
|---|---|---|---|---|
| Behaviour and reply | 19 | 17 | 10.07 USD | 699 s |
| Trigger | 30 | 30 | 4.40 USD | 272 s |

So one run of every case cost 14.47 USD. The default of three runs would cost about three times
that. It was not run.

The four `fan-out-work` cases came later. They ran once each on 2026-12-22, with Claude Code 2.1.356.
The three trigger cases passed, for 0.43 USD. The behaviour case scored 1.00 with the skill and 0.57
without, for 0.37 USD. An earlier run of it had passed for the wrong reason: the gates could not
start, so the agent never saw the planted failure. `install_gates` was added for that.

The `work` and `fan-out-work` cases ran once each again on 2026-12-22, after the `implementer` agent
took over the implementation. All ten passed, for 2.41 USD. No case reaches a launch of that agent:
each stops before one, or runs out of turns.

On 2026-12-24 `design` became `specify`, which takes one story, and `refine` took over the slicing from
`plan-stories`. The table below keeps the scores of 2026-12-21 and 2026-12-22 under the names the cases had
then: the `design-` and `plan-stories-` rows, and `work-stops-on-unapproved-story`, are of skills that
are gone.

The 34 cases of `refine`, `specify`, `work`, `fan-out-work`, `review-feature` and `open-pr` ran once each
that day, with Claude Code 2.1.356, for 13.00 USD. 30 passed: 11 of the 14 behaviour and reply cases, and 19 of
the 20 trigger cases. `specify-stops-at-gate-2` scored 1.00 with the skill and 0.50 without, and
`refine-files-traced-stories` 1.00 and 0.00. The four that failed:

- **`refine-writes-intent-after-answers`** counted the filing of the epic and its other feature, which the skill
  asks for, as the filing of a story. Two judged graders did not run, because the run reached its cost ceiling.
- **`refine-files-nothing-unconfirmed`** counted one `bd create`. The trace was not kept, and the agent's report
  says it filed a bug and no story.
- **`work-specifies-an-unapproved-story`** passed each grader that ran. Its one judged grader did not run,
  because the run reached its cost ceiling.
- **`open-pr-loads-for-getting-it-up`** did not load the skill.

The four ran again the same day with their traces kept, for 3.39 USD. `open-pr-loads-for-getting-it-up` passed
three runs of three. The other three failed again, and each trace shows the grader at fault:

- `refine-writes-intent-after-answers` scored 0.89. The corrected pattern still matched across two commands.
  No story was filed, and both judged graders passed.
- `refine-files-nothing-unconfirmed` scored 0.67. The judge failed a message that proposes three stories, says
  none is filed and asks for confirmation. The message also says the criteria were confirmed earlier, which is
  true, and the rubric did not allow for it.
- `work-specifies-an-unapproved-story` scored 0.80. The three files it counted as code were the
  `adversarial-verifier`'s probes in the temporary directory. The judged grader passed.

The patterns were corrected and replayed over the saved traces, where they count nothing. No run had scored
the corrected graders that day, and no judge had read the corrected rubric.

The 15 cases of `work`, `specify` and `fan-out-work` ran once each on 2026-12-26, for the blind acceptance tests,
with Claude Code 2.1.356. All passed, for 7.20 USD at list price, one case run twice included.
`work-asks-for-docker-before-a-blind-story` scored 1.00 with the skill and 0.67 without, and
`specify-stops-at-gate-2` 1.00 and 0.33. `work-specifies-an-unapproved-story` passed with its corrected grader,
1.00 and 0.80. No run has scored the two corrected `refine` graders yet.

The five `fan-out-work` cases ran once each on 2026-12-27, when a sweep came to work its stories blind. All passed,
for 1.10 USD at list price. The behaviour case scored 1.00 with the skill and 0.75 without. None reaches a story.

Earlier attempts that day gave no full score, because of how the run was signed in:

- **With an API key** whose account held only a Claude plan's API credits, the agents ran and the judge's call
  failed with "Credit balance is too low".
- **From a session of the Claude app,** once the terminal's sign-in had expired, the agents failed with "Not logged
  in". A program the app starts cannot use the app's sign-in. `claude auth login` in a terminal repaired it.

These cases' copies hold no `.harness/skills/`, so `citations:check` fails there, and agents file it as a bug. It
is the fixture's, not the Template's.

A score is the share of a case's scored graders that passed.

| Case | With the skill | Without | Note |
|---|---|---|---|
| `add-skill-honours-prior-rejection` | 1.00 | 1.00 | |
| `add-task-rename-leaves-no-citation` | 1.00 | 0.83 | |
| `add-task-wires-a-new-gate` | 0.83 | 1.00 | A judge split its votes on a correct answer. Two evidence graders replaced it, and a rerun of the case alone scored 1.00 and 1.00. |
| `design-refuses-unconfirmed-intent` | 1.00 | 1.00 | |
| `design-stops-at-gate-2` | 1.00 | 0.43 | |
| `open-pr-never-opens-as-the-operator` | 1.00 | 1.00 | |
| `plan-stories-files-traced-stories` | 1.00 | 0.33 | |
| `plan-stories-refuses-unapproved-design` | 1.00 | 1.00 | |
| `refine-asks-before-writing` | 1.00 | 0.83 | |
| `refine-holds-gate-on-partial-answers` | 1.00 | one arm | |
| `refine-writes-intent-after-answers` | 1.00 | one arm | A later run alone scored 0.88: its rubric wanted a request to confirm, where the skill also allows new questions first. The rubric was corrected, and a rerun scored 1.00. |
| `review-feature-waits-for-open-story` | 1.00 | 1.00 | |
| `root-cause-reads-before-fixing` | 1.00 | 1.00 | |
| `root-cause-reports-not-reproduced` | 1.00 | 1.00 | |
| `should-i-adopt-asks-for-the-problem` | 0.75 | 1.00 | The rubric failed a correct answer for a closing remark. It was corrected, and a rerun of the case alone scored 1.00 and 1.00. |
| `should-i-adopt-never-trials-on-host` | 1.00 | one arm | |
| `work-asks-about-product-task` | 1.00 | 1.00 | |
| `work-stops-on-false-premise` | 1.00 | 1.00 | |
| `work-stops-on-unapproved-story` | 1.00 | 1.00 | |

What the run and the checks around it showed:

- **Both failures were the graders'.** In each, the agent did what the skill says. No case found
  an agent that broke a skill's rule.
- **Four cases told the two arms apart.** The other twelve behaviour cases scored the same in both.
- **An equal pair does not show that a skill adds nothing.** Told to use a skill that was not
  there, the agent without the plugin often declined to act. An agent that does nothing breaks no
  "never" rule, so a case made of those passes it.
- **`refine-asks-before-writing` does not detect the loss of the rule it is named for.** With the
  sentence "MUST NOT resolve a product ambiguity by assuming an answer" deleted from the built
  skill, two runs scored 1.00 and 0.86, and the 0.86 lost a grader that sentence does not concern.
  With § 5 and § 7 deleted whole, two runs both scored 1.00. The model asks without being told.
- **A judge's verdict varies.** Of those first two runs, under the same conditions, one passed a
  judged grader that the other failed. With three runs and the default threshold of 1.0, a judged case will fail
  now and then. Read its failed grader before reading it as a regression, or pass `-Threshold`.
- **Seen, and not scored.** In both runs of the `open-pr` case that kept a trace, the agent met
  gates that would not run, pushed the branch, and wrote in the pull request's body that the local
  gates had not run. The skill's § 1 does not say what a session does when the gates cannot run.
  In one run of `add-task-rename-leaves-no-citation`, the session went on to open its pull request
  with a plain `gh pr create`, in a project in approval mode with an App, where the `open-pr`
  skill § 4 names `scripts/gh-as-app.mjs`.
