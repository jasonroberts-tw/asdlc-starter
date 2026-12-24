# The implementer agent, and fan-out as a skill: a plan

**Written:** 2026-12-22

**Status:** Pull request 1 merged on 2026-12-22 as PR 43. Pull request 2 departs from the table below in one place: the checks that stop a story with no approved design, and a product task with no feature, moved to `work` § 1, before the claim, because each ends in a question for the operator.

**This is step 1 of the order in `docs/adr/0013-a-design-is-approved-per-story.md`. It moves implementation out of the `work` skill into an agent, and turns the `fan-out-work` agent into a skill.** Where this plan and that record disagree, the record wins.

It changes who does the work, not the rules the work follows. The four tracks, Gate 2, protected tests, the review bound and `via-merge` stay as they are.

## Two pull requests

The Skill evaluations under `tests/skills/` record what each skill does today, and their free check fails when a skill has no cases. So a new skill lands with its cases, and the `work` cases show whether the split changed `work`'s behaviour.

| Pull request | What it does | Why it is separate |
|---|---|---|
| 1. Fan-out as a skill | Moves the prompt and corrects each reference to it | It fixes a contradiction that exists today, and changes no behaviour |
| 2. The implementer | Adds the agent, and shortens `work` and the lane's brief | It changes how every issue is worked, so it needs the paid runs |

## Pull request 1: fan-out as a skill

The prompt moves from `template/.harness/agents/fan-out-work.md` to `template/.harness/skills/fan-out-work/SKILL.md`. Its name and its steps stay the same.

| File under `template/` | Change |
|---|---|
| `.harness/agents/README.md`, `.harness/skills/README.md` | Move the row |
| `.harness/skills/work/SKILL.md` § 2 | Name the skill, not a sub-agent |
| `.harness/skills/plan-stories/SKILL.md` § 5 | "skill" for "agent" |
| `policy/agent-workflows.json` | The path and the word "agent" in `describes`, `whatItDoesNOTDo`, `reviewMaxRoundsMeans` and `fanOutMaxLanesMeans` |
| `policy/README.md` | The same words in the `agent-workflows.json` row |
| `policy/prompt-budgets.json` | Move the row to the new path |
| `policy/vocabulary.json` | "agent" in `issuePrioritiesMeans` |
| `tools/integrations/selftest.mjs` | Four assertions read the agent's rendered file. Point them at the skill, and assert that no agent of that name is rendered |

Outside `template/`, the root `README.md` calls it an agent once. Older plans and records keep their words, because they are true about their date.

The new skill also needs its cases under `tests/skills/`: one behaviour case tagged `smoke`, two that expect it to load, and one that expects it left alone.

## Pull request 2: the implementer

### Who does what

| `work` today | After |
|---|---|
| § 1 Verify the premise | `work`. The verified premise goes into the brief, with its sources |
| § 2 Partition | `work` hands several issues to the `fan-out-work` skill |
| § 3 Claim, make the worktree | `work` |
| § 4 Implement on the issue's track | `implementer` |
| § 5 Rebase and gate again | `implementer` |
| § 6 Review | `work` launches the `spec-reviewer`, and sends the gaps back to the implementer |
| § 7 to § 9 Integrate, close, report | `work` |

`work` keeps its section numbers, because other prompts cite § 6 and the citations gate checks them. § 4 becomes the handover, and § 5 becomes reading the report.

### The brief

The session gives the implementer:

- the issue ids, in order, and the track of each;
- the spec's path, when there is one;
- what § 1 verified, with a source for each claim;
- the setup command, when the worktree is not set up yet;
- for a lane, its anchors.

The agent's own prompt carries what every lane's brief repeats today: never end a turn while a command runs, and file outside-the-repository criteria as `human` issues.

### The report

The implementer writes `.scratch/implementer-report.md` in its worktree, and ends with the same text. It writes a file because an agent's final message may not arrive.

1. **Status:** `done`, `blocked`, or `needs a decision`. The last one comes with the question and its options.
2. **Branch and commits.**
3. **Gates:** the command and its result, as measured.
4. **Follow-ups filed,** by id.
5. **Any premise it found false.**

### What the implementer never does

It never claims or closes an issue, opens a pull request, merges, or launches its own reviewer. It never asks the operator. Each place where § 4 stops for the operator today returns `needs a decision` instead. `work` asks the operator, then resumes the same implementer with the answer. A CLI that cannot resume an agent starts a new one with the report and the answer.

### The worktree

For one issue, the session makes the worktree as it does today, and the implementer starts inside it. Review and the pull request then stay on one branch. For several issues, `fan-out-work` launches one implementer per lane, each in a worktree of its own.

### Files

| File under `template/` | Change |
|---|---|
| `.harness/agents/implementer.md` | New. Takes the text of `work` § 4 and § 5 |
| `.harness/skills/work/SKILL.md` | § 4 to § 6, as above |
| `.harness/skills/fan-out-work/SKILL.md` | § 4 launches an `implementer`. The brief drops its exceptions to `work` |
| `.harness/worktree-CONTEXT.md.tmpl` | § Finishing, see the first risk below |
| `.harness/skills/design/SKILL.md` § 6 | The implementer writes the unit tests, not `work` |
| `.harness/agents/README.md`, `.harness/skills/README.md` | A new row, and `work`'s new role |
| `policy/vocabulary.json` | `foundIssueCommandMeans` cites `work` § 4, whose filing rule moves to the agent |
| `policy/prompt-budgets.json` | A row for the agent, and lower figures for `work` and `fan-out-work` |
| `tools/integrations/selftest.mjs` | Every CLI renders the agent, with no substitution left unfilled |

The root `README.md` gains the agent in § What the Template provides.

## Risks

1. **The worktree briefing tells its reader to open the pull request.** Its § Finishing step 4 says to integrate, and the briefing wins over `AGENTS.md`. An implementer that reads it would obey it. That step must say that it binds the session that runs `work`, and that an implementer stops at its report.
2. **A one-line fix pays for a launch.** The implementer reads the code again before it changes anything. The operator was told this cost when the split was proposed.
3. **A headless session could end before its implementer does.** Claude Code starts a subagent in the background by default. Under `claude -p`, Claude can wait for one, on its own judgment or when asked. So `work` must say to wait. The Work run tests it.
4. **Three CLIs are untested.** Nobody has checked that a subagent in Codex, Copilot or OpenCode starts in its parent's directory. Where it does not, the brief has to name the worktree's path.

## Acceptance

Pull request 1:

- `mise run gates:all` passes in `template/`.
- `git grep 'agents/fan-out-work'` finds only older plans and records, and this plan.
- The Template test passes without an agent credential.

Pull request 2, as well:

- The Work run passes. Its transcript shows an `implementer` launched and the issue closed by the session, not by the agent. The gates check needs no change, because it already reads a subagent's calls.
- The `work` cases in the Skill evaluations give the same verdicts as before the split.
- One trial with an unclear criterion: the implementer returns `needs a decision`, and the resumed run finishes.
- One fan-out trial with two lanes: neither lane opens a pull request.

The Work run, the evaluations and both trials cost money, so the operator starts them.
