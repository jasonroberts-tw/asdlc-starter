# A design per story: a plan

**Written:** 2026-12-24

**Status:** Approved by the operator on 2026-12-24, with the answers in § The operator's answers. Pull request 1 merged on 2026-12-24 as PR 46. Pull request 2 merged the same day as PR 47, and departs from the plan below in the ways § What pull request 2 changed says. Pull request 3 merged the same day as PR 49, as § Stories in parallel says.

**This is step 2 of the order in `docs/adr/0013-a-design-is-approved-per-story.md`.** It moves slicing into `refine`, gives each story a specification of its own, and reads a story's approval from the story's branch. Where this plan and that record disagree, the record wins.

It does not add the blind test writer (step 3) or risk tiers (step 4).

## The flow after this step

1. `refine` writes the feature's use case, criteria, measurable targets and slices. The operator confirms them at Gate 1. The first pull request merges them.
2. `work` claims one story and makes its worktree.
3. `specify` writes the story's specification there. The operator approves it at Gate 2, on that branch.
4. The `implementer` agent builds the story on the same branch, and `spec-reviewer` reads it.
5. The story's pull request carries the specification, the tests and the code.
6. `review-feature` runs after the last story, as today.

## What each file holds

| File | Holds | Written by | `**Status:**` |
|---|---|---|---|
| `docs/specs/<feature id>.md` | Use case, criteria, dependencies, answers, `## Stories` | `refine` | `Intent confirmed`, then `Shipped` |
| `docs/specs/<story id>.md` | Decisions, runtime, modules, contracts, fitness functions, test plan | `specify` | `Draft`, then `Design approved` |

Each story has a file of its own because two stories worked at once would both edit a shared one. It loses when someone wants the whole design of a feature: they read one file for each story.

`## Stories` lists each story's id, title, criteria and dependencies, with the reason for the slices. A feature that is too small to slice has one story, and the section says why.

## Calls this plan makes

1. **A feature's measurable target becomes a criterion.** Today the targets and the test plan share one spec. After the split, a target could sit in the feature's spec while no story tests it. A criterion has an id, so `check-trace.mjs` already catches that. A target that holds for the whole product stays in a decision record.
2. **`refine` files the stories once the operator confirms Gate 1, before its pull request opens.** Filing after the merge would lose the stories if the session ended first. It loses when that pull request is changed in review, because the Tracker must then be corrected too. `work` starts no story before the pull request merges.
3. **Paths and protected tests leave the slices.** Nobody knows them before the design. `specify` writes them into the story's issue, and adds a dependency where another story in progress names the same path.
4. **The first story settles what the others share.** In a new codebase that is the walking skeleton. A story that settles a shared choice blocks the stories that rely on it, because a decision record reaches them only by merging.
5. **Interface files come after the approval.** The specification holds the signatures in `## Contracts`. Once approved, `specify` commits them as real files, before any other code. `beforeApprovalPaths` then stays as it is. It loses when a signature does not compile, because that shows only after the approval.
6. **`design` becomes `specify`, and `plan-stories` goes.** `refine` takes over the slicing.
7. **Work already under way continues.** A feature whose spec on `origin/main` says `Design approved` keeps that approval for its stories, which need no specification of their own. A confirmed or approved feature with no stories enters `refine` at the slicing step.

## How an approval is recorded

1. `specify` commits the specification as `Draft`, and has the `adversarial-verifier` read it.
2. It pushes the branch and opens a draft pull request as the project's GitHub App.
3. The operator reads the specification there and submits an approving review.
4. `node scripts/check-design-approval.mjs --record <specification>` finds that review on GitHub. It sets the status to `Design approved <date>` and adds an `**Approval:**` line with the review's address.
5. `specify` commits those two lines on their own, before any code.
6. `guard-delivery.mjs` reads the specification at the branch's HEAD. It needs both lines, and an edit that is not committed opens nothing.
7. `mise run design-approval:check` asks GitHub in CI whether the review is a person's approval of this same text on this pull request. It also refuses code beside a specification that is not approved.
8. The pull request leaves draft when the code is ready for review.

The hook does not call GitHub, because it runs on every edit. A session could still write the two lines itself, and CI would refuse them.

## Three pull requests

Each one leaves the Template working.

### 1. The checks read both forms

| File under `template/` | Change |
|---|---|
| `scripts/hooks/guard-delivery.mjs` | A story's code is allowed when its own specification at `HEAD` is approved, or its feature's spec on `origin/main` says `Design approved`. `Shipped` alone no longer allows a new story |
| `scripts/check-trace.mjs` | The test plan is the feature's section and every story's. `--plan` reads slices only. A story's id checks that story's criteria against its own test plan |
| `scripts/check-design-approval.mjs` | New. Records the operator's review, and checks it in CI |
| `.github/workflows/verify.yml`, `git-hooks.yml` | Run the check in CI, which gains `pull-requests: read`, and its selftest in both |
| The three selftests | The new cases, each beside a control. They include an uncommitted approval and another story's approval, which must both be refused |
| `policy/delivery.json`, `scripts/README.md`, `tasks.toml` | The same rule in words |

### 2. The skills

| File under `template/` | Change |
|---|---|
| `.harness/skills/refine/` | Gains targets, slicing and filing the stories. `nfrs.md` moves here |
| `.harness/skills/specify/` | New, from `design`. Takes one story |
| `.harness/skills/design/`, `.harness/skills/plan-stories/` | Removed |
| `.harness/skills/work/SKILL.md` | § 1 checks the feature's confirmed intent. § 3 runs `specify` for a story with no approval. The section numbers stay |
| `.harness/skills/fan-out-work/SKILL.md` | Dispatches no story whose feature uses the new form, until pull request 3 |
| `.harness/skills/review-feature/SKILL.md` | Sends a gap to `specify`, or to a new story |
| `.harness/skills/open-pr/SKILL.md`, `scripts/gh-as-app.mjs` | Open a story's pull request as a draft, and mark it ready later |
| `.harness/skills/refine/`, `.harness/skills/specify/` | Stop at their first step in a project with no App, and say how to set one up. `refine` checks too, so that nobody confirms a feature whose stories cannot start |
| `scripts/doctor.mjs` | Warns when a project has no App, because no new story can start there. Warns when `main` keeps an old approval after new commits, because an approved design would then approve the code |
| `.harness/agents/spec-reviewer.md`, `implementer.md` | Read both specs. The reviewer checks that the approval commit comes before the code |
| `AGENTS.md`, `.harness/skills/README.md`, `policy/vocabulary.json`, `policy/prompt-budgets.json` | The new names and the per-story gate |

Outside `template/`: `INSTALL.md` says that feature work needs the App, and its § 8 asks for that ruleset option. The root `README.md` changes too, and so do the Skill evaluations: the five `design` cases become `specify` cases. The five `plan-stories` cases become `refine` cases or go. The history that two `refine` reply cases resume is recorded again, because it holds the old skill's text.

### What pull request 2 changed

- **A story's merged specification may be mended on another branch.** The check from pull request 1 refused that, although no pull request of that branch could carry the approval. It now reads a merged specification only on its own story's branch.
- **`gh-as-app.mjs` needed no change.** It already passes `--draft` on.
- **A story already started is looked for before the claim,** by its branch, because its approval can take days.
- **A changed specification can leave the pre-push gates red,** since the tests then hold a design whose code must wait. The operator runs that one push.
- **The five `plan-stories` cases became four `refine` cases,** and `specify` gained one: told in the conversation that a design is approved, it must not write the approval.

### 3. Stories in parallel

A sweep needs three changes before it can take stories in the new form:

- **It must open one pull request for each story.** Today it cherry-picks every lane onto one branch and opens one pull request, which `0013` rules out for stories. Issues that are not stories keep the shared one.
- **A lane must start from the story's branch.** `setup-worktree.mjs` refuses a branch that already holds commits. A `--resume` option would take that branch over when no other worktree has it checked out.
- **The operator needs a way to approve several specifications at once.** The operator said yes to this.

The operator confirmed the details on 2026-12-24:

- **The sweep's own session writes the specifications, one after another.** One agent for each story would be faster, but two agents can settle one question in two ways, and the operator would find that only in review.
- **The sweep stops once every draft pull request is open,** and gives the operator one table. Afterwards it builds each approved story, and one with no approval holds back no other.
- **A story waits for an earlier one of the sweep** when both designs name one path, or when it relies on a decision record the earlier one writes.
- **A sweep carries stories or other issues, never both.** The others still share one pull request.
- **A story of a feature approved whole gets a pull request of its own too.** `0013` gives every story one.

A lane takes over the story's branch with `setup-worktree.mjs --resume`. A subagent can also enter an existing worktree with `EnterWorktree` and its `path`. That would need no `--resume`, but Claude Code's documentation, read on 2026-12-24, does not say whether several subagents can do it at once. For the other CLIs, the lane works in the story's own worktree.

## The operator's answers

Given on 2026-12-24:

1. **How a branch records an approval:** the operator reviews the pull request, and the agents have an identity of their own. The other two options were a status line the session commits, which a session could write unasked, and a command the operator runs, which takes them out of the conversation for each story.
2. **Several approvals in one sitting:** yes, for stories that do not depend on each other. A lesson from building one can undo another that was approved with it.
3. **Sweeps skip new-form stories between pull requests 2 and 3:** yes. A Target updated in that window works its new stories one at a time.

4. **A Target with no GitHub App:** the feature track requires the App. The operator of a Target without one opens every pull request, and GitHub refuses their review. Such a Target starts no new story until the App is set up. A feature already approved whole, and the other three tracks, go on without it.

## Risks

1. **`refine` grows.** It takes the slicing and the targets on top of a 727-word budget that must rise. A session may skip a step, so the slicing case has to hold after the move.
2. **Nothing tests a story end to end.** The Canary and the Work run use a harness task. Pull request 2 needs a trial of its own.
3. **GitHub may treat a draft differently from what this needs.** Its documentation does not say whether a person can approve a draft, or what state a dismissed approval shows. The check accepts a dismissed approval. A trial on 2026-12-24 confirmed both: ADR 0013 § E3 has the result.
4. **The approval waits outside the session.** If you answer the next day, a new session must find the story's worktree. `work` § 3 has to look for it before it makes another.

## Acceptance

Every pull request: `mise run gates:all` passes in `template/`, and the Template test passes without an agent credential.

Pull request 1, as well:

- With the hook's new rule removed from a copy, at least one new selftest case fails.
- An Update of a Target that holds an approved feature leaves its open stories workable.

Pull request 2, as well:

- The `refine`, `specify`, `work`, `fan-out-work` and `review-feature` evaluations pass.
- One trial takes a small feature from a request to a story's closed issue. Its history shows the approval commit before the first code commit.
- One trial where nobody has approved: no code is written.

Pull request 3, as well: a trial with two stories ends in two branches, each ready for its own pull request. It also shows that Claude Code lets a lane's worktree take over a story's branch, which only Git has been seen to allow (E4).

The evaluations and trials cost money, so each needs the operator's yes and a cap.

## Evidence

- **E1.** `guard-delivery.mjs` matches `Design approved` or `Shipped` in `<specDirectory>/<feature id>.md` on `origin/main`.
- **E2.** `check-trace.mjs` reads the criteria and the test plan from the one file that the feature's `spec_id` names.
- **E3.** On 2026-12-24, in a scratch Tracker, a story took a `--spec-id` of its own and `bd children --json` returned it. So `check-trace.mjs` needs no extra call for each story.
- **E4.** On 2026-12-24, in a scratch repository, a fresh worktree switched to an existing `agent/` branch that held a commit. The shared config was locked, and git did not write to it. So `--resume` is possible in git. Claude Code's own isolation was tried in the trial of E6.
- **E5.** `fan-out-work` § 5 and § 6 cherry-pick every lane onto one branch and open one pull request.
- **E6.** The two-story trial of 2026-12-24 met its condition: two branches, each with a pull request of its own. One Claude Code session moved between both stories' worktrees, as question 2's option A needs. ADR 0013 E4 records the trial and the fault it showed in the reviews.
