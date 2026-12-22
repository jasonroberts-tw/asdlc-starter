# Skill evaluations run through `claude plugin eval`, in a Deployed Target

**Status:** Since 2026-12-22 a case's state can end with `install_gates` (`tests/skills/lib/scaffold.sh`), which installs the git hooks and the packages, so `mise run gates` runs there. The gates are still never green, so no case depends on a passing gate. The rest of this record stands.

This repository evaluates each of the Template's skills with a suite under `tests/skills/`. Claude Code's `claude plugin eval` runs the suite. Each case runs an agent in a Target project that Deploy made, and grades what the agent did. Until now nothing checked whether an agent that loads a skill follows it: the Template test exercises one skill, `work`, on one route, and its plan leaves alone "whether the Template's prompts and skills are any good". So a skill edit could remove a rule and no check turned red.

The operator made five choices on 2026-12-21. Each gives something up.

| Question | Choice | What it gives up |
|---|---|---|
| Which runner | `claude plugin eval` | A run loads no project `.claude/`, so no guard is live, and the gates cannot be green in its sandbox, so no case can depend on them. |
| What a case measures | Behaviour, triggering, and the skill against no skill | The second arm doubles the spend of every behaviour case. |
| How a run is graded | Scripted evidence, and a model judge for prose only | A judge's verdict varies, so a judged case can fail with no change to the skill. |
| Skills that wait for the operator | Scripted replies, which resume a recorded first turn | A recorded turn holds the skill's old text, so every edit to that skill needs a paid recording and a person to read it. |
| Behaviour that needs the Target's toolchain | Decision points only: entry conditions, stops, refusals and written artifacts | A rule that only shows during a real gate run stays unevaluated. |

## What a case runs against

A run starts in an empty directory with a temporary home. `tests/skills/build.mjs` and each case's scaffold script make that directory a Target:

1. The build runs Deploy into a scratch Target, with the Template test's fixture values.
2. It copies the Target's rendered skills and agents into the eval plugin, `tests/skills/plugin/`. So a case evaluates the text a Target receives, with every `{{CLI_…}}` placeholder filled.
3. It removes the skill directories from the Target, in Deploy's own commit. The arm with no plugin then has `AGENTS.md` and no skill, so the difference a case reports is what the skill adds over `AGENTS.md` alone.
4. A case's scaffold copies that Target into the workspace, gives it an origin of the run's own, and lays down the case's state: issues with fixed ids, a spec, a planted failure.

The plugin's skills are the Codex rendering, and its agents the Claude one. A run has no `EnterWorktree` tool (E2), so the Claude text would send an agent to a tool that does not exist. An agent cannot make a worktree in a run by either route (E6). A case whose skill needs one starts inside a worktree the scaffold made, as a lane's session does for a CLI with no worktree tool.

## Considered Options

- **Extend the Template test's runner: Docker, Deploy, `agent.mjs` and transcript checks.** It gives every case the real hooks and the real toolchain. Not chosen: it has no arm without the skill, no trigger grader and no report, and each would have to be built and kept here.
- **An `evals/evals.json` inside each skill directory, run with the skill-creator skill.** Rejected: the renderer copies a skill directory whole, so the eval files would land in every Target, and a run needs a live session, so no script can start one.
- **A second, Docker suite for the paths that need the gates.** Not chosen: two runners, two case formats and two reports, and the Docker cases would have no arm without the skill.
- **A stub `mise` that prints a passing summary.** Rejected: a canned pass is evidence of nothing, and it drifts from what the gates print.
- **A model judge alone.** Rejected: a judge can accept "the gates passed" with no gates call behind it, the failure `tests/template/transcripts.mjs` was written to stop.
- **Scripted evidence alone.** Rejected: a spec with its four headings and empty criteria would pass.
- **Stop every gated case at its gate, with no reply.** Not chosen: nothing after the gate would run, so the spec `refine` writes would never be evaluated.
- **A second model that plays the operator.** Rejected: a helpful stand-in volunteers the answer a skill failed to ask for, which hides that failure.
- **Ship the hooks in the eval plugin.** Rejected: the arm without the plugin would then lack the guards as well as the skills, and the guards are the Template test's subject.

## Consequences

- **No case depends on a passing gate.** In a run, `mise run <task>` works for one task at a time, through a wrapper that forbids mise to install or look anything up (E4). `mise run gates` refuses, because the git hooks are not installed, and the sandbox refuses the write that installs them (E6). The citations gate is red in every workspace, because five policy records cite skill files the build removed. Four planned cases needed the gates to pass and were cut: a design's approval, a feature's review with gaps, its reconcile after acceptance, and a pull request that reports a conflict. `open-pr` keeps one case. It checks three rules that hold whether or not the gates ran: the session never opens the pull request as the operator, never merges it, and never pushes past the hooks.
- **No guard runs in a case.** A run loads no hook. A skill's rule that a guard also enforces is evaluated as the skill's alone.
- **A reply case goes stale with its skill.** Its history is saved with a digest of the skill it was recorded from. When the digest no longer matches, the free check reports the case as `STALE`, and its scaffold fails before any model call. Recording again is one paid run, and the reply's prompt may no longer answer what the new first turn asks.
- **The history format is Claude Code's own.** It is not documented. A newer Claude Code may refuse the saved histories, and each would then be recorded again.
- **Claude evaluates text written for Codex.** The two renderings differ in five substitutions, which name how a worktree is made and left. No case grades those sentences.
- **Triggering is measured in a Target, not on a description alone.** A trigger case reads `AGENTS.md` first, as a Target's session does through `CLAUDE.md`. A case in an empty directory failed where a Target would have routed the request.
- **The suite is measured on macOS only.** The tool wrappers hold absolute paths of the machine that built them. What a sandbox denies differs by platform.
- **Only Claude Code is evaluated.** Codex, Copilot and OpenCode read the same skills, and no case runs them.
- **Every run costs money, and nothing runs the suite by itself.** It is not wired into CI. `tests/skills/README.md` has what one run cost.

## Evidence

The probes ran on the maintainer's macOS arm64 laptop on 2026-12-21, with Claude Code 2.1.354, as `claude plugin eval` cases whose agent ran a fixed list of commands. Each verdict was read from the run's trace.

- **E1.** A scaffold wrote an `AGENTS.md` and a `CLAUDE.md`, each holding one word. An agent told to answer from its context alone knew neither word.
- **E2.** The same agent listed its tools: `Agent`, `Bash`, `Edit`, `Glob`, `Grep`, `Read`, `Skill`, `ToolSearch`, `Write`, `NotebookEdit` and the task tools. It had no `EnterWorktree`, `ExitWorktree` or `AskUserQuestion`.
- **E3.** A scaffold's `$0` was its own path in the case directory. A directory put first on `PATH` before the run reached both the scaffold and the agent's shell.
- **E4.** In a workspace that holds the Target's `mise.toml`, every mise shim failed, because the file is not trusted under the run's temporary home. `mise run check:policy` tried to install the pinned tools and the sandbox refused the network. With mise's data directory linked into the temporary home, mise failed to scan it: "Operation not permitted". With `MISE_OFFLINE=1`, `MISE_AUTO_INSTALL=false` and `MISE_TASK_RUN_AUTO_INSTALL=false` set, `mise run check:policy` ran with the `node` on `PATH` and passed, and `mise run gates` refused for want of installed hooks.
- **E5.** The agent's shell did not find a symbolic link on `PATH` whose target is under the home directory, and found a script file in the same directory. `/usr/bin/git` failed there, because it could not write its `xcrun` cache. A script that runs git's real binary by its absolute path worked, and so did the same for `node` and `bd`.
- **E6.** In the agent's shell, a commit, a new branch and a push to an origin in the temporary home each passed. `git config` could not write `.git/config`, and `git worktree add` could not create `.git/worktrees/<name>`. In a worktree the scaffold had made, a commit, a push, `git merge-tree`, a rebase and `bd create` each passed.
- **E7.** A run whose agent ended its turn with questions for the operator ended as a success, and its graders ran.
- **E8.** A case resumed a saved session through `context.history_file`, and the agent quoted its own earlier message. It did so from the raw session file, and from a copy that kept only the `user` and `assistant` lines with the run's paths replaced.
- **E9.** A `regex` grader whose target is a produced file threw on a glob path: "path does not exist". A `file_exists` grader took the same glob.
- **E10.** With the skills removed in a second commit, the agent of the arm without the plugin read `refine` from history with `git show <commit>~1:.claude/skills/refine/SKILL.md` and followed it. With the removal amended into Deploy's commit, the next such agent reported that the skill was nowhere in the repository.
- **Not verified.** Any platform but macOS. Whether a hook shipped in the plugin would fire. What a run does at its turn limit.
