# A design is approved per story, and a delivery step is a skill or an agent by who supervises it

The Template's delivery workflow will follow the operator's software delivery diagram, from Refine to Review. In that diagram a feature's stories come out of Refine, and each story then gets its own specification. So the operator will approve a design once per story, not once per feature. The operator chose this on 2026-12-22.

Today the order is the other way round. `design` designs the whole feature, the operator approves it at Gate 2, and only then does `plan-stories` slice it. A later story is then built on a design made before the first story taught anyone anything.

This replaces one call of 2026-12-18. That call let `design` take an epic's features in one pass, with one Gate 2 for all of them.

This record names the target, and § Order says how the work reaches it. Steps 1 and 2 had both merged by 2026-12-24, and step 3 by 2026-12-28.

## The pull requests

The operator set these on 2026-12-22:

1. **Refine opens one pull request for the whole feature.** It holds the intent, the acceptance criteria and the slicing decision. That decision lists the stories, or says that the feature is too small to slice.
2. **Each story opens one pull request for everything after that.** It holds the story's specification, its acceptance tests and its implementation.

A feature with three stories therefore takes four pull requests. A feature that is not sliced has one story, so it takes two.

The operator approves a story's specification on the story's branch, before any implementation code is written there. That approval no longer waits for a merge.

## How a design is approved

The operator settled these on 2026-12-24, with the plan for step 2:

1. **The approval is the operator's approving review on the story's draft pull request.** The agents act under an identity of their own, the project's GitHub App. The App opens the pull request, so the operator can review it: GitHub lets nobody approve their own.
2. **A story's specification is a file of its own,** `<story id>.md` beside the feature's spec. Two stories worked at once then edit no shared file.
3. **The specification cites the review.** A script reads the review from GitHub and writes it in. The delivery hook reads that line on every edit, and a CI step asks GitHub whether the review is real.
4. **The operator may approve several specifications in one sitting,** when those stories do not depend on each other. An early story can still undo a specification approved with it.
5. **The feature track needs the GitHub App.** Without one, the operator opens every pull request, and GitHub refuses their review. The other option was to let the session record a spoken approval there. It was rejected, because a session could then write an approval nobody gave, and CI could not tell.

## What makes a step a skill or an agent

- **A skill** is a procedure the current session follows. It is a workflow step, an ad hoc activity, or a procedure that other skills call, as `root-cause` is.
- **An agent** is a task handed to a fresh context. It passes three tests:
  1. A written brief can hold everything it needs.
  2. It never needs an answer partway through. It can stop and return the question instead.
  3. The separation buys something: independence, fewer tools, parallel work, or a smaller main context.

An agent returns a report that opens with its status: done, blocked, or needs a decision. A skill names what it produced and the state it left, and writes no second copy of an artifact.

## The target shape

The diagram colours each step by who does it. A step a person does with AI is a skill. A step AI does unsupervised is an agent.

| Step in the diagram | Who | Form in the Template | Comes from |
|---|---|---|---|
| Refine | Person and AI | `refine` skill | `refine`, with the slicing decision from `plan-stories` and the NFR targets from `design` |
| Specification, per story | Person and AI | `specify` skill | `design`, plus a risk tier |
| Acceptance tests, per story | Person and AI | An agent writes them, and a person approves them | `work` § 4 |
| Implementation | AI, unsupervised | `implementer` agent | `work` § 4 and § 5 |
| Review | AI for low risk, a person for high | `spec-reviewer` agent and `open-pr` skill | Both exist |
| The iteration around one story | | `work` skill, which launches the agents and routes what fails | `work` |
| Several iterations at once | | `fan-out-work` skill | The `fan-out-work` agent |

Acceptance tests are the one exception to the colour rule. Their writer must not see the implementation, and only a fresh context guarantees that.

The operator has approved the per-story design and the pull requests above. The rest of this table was put to the operator on the same day, and each row is confirmed or changed when its step below is planned.

## Considered Options

- **Keep one design approval per feature.** Rejected by the operator. It costs the operator the fewest approvals. Its later stories follow a design that the earlier ones may have disproved.
- **Make all of `work` an agent.** Not proposed. An agent cannot ask the operator what to do about a false premise or a gap that stays open, and it would sit idle while a person decides whether to merge.
- **Give each story's specification a pull request of its own.** Rejected by the operator. The delivery hook would work as it does today, and every story would wait for a merge before its first line of code.
- **Leave `work` whole, as a skill.** Not proposed. A fan-out lane then follows `work` with a list of exceptions in its brief, and a missed exception could make a lane open its own pull request.
- **Leave `fan-out-work` an agent.** Not proposed. Its own prompt says it must run in the session the user started, because one launched as an agent got none of its lanes' reports. `work` § 2 contradicts that today.

## Consequences

- **The operator approves more often.** One Target's epic had 4 features and 19 stories, and one pass designed all of it (E1). Under this record it would take 19 approvals.
- **An approval is easier to fake.** The delivery hook reads the approval from `origin/main` today, because a session's own branch cannot change that. An approval on the story's branch is a line the session itself could write. The hook would still stop a slip, which is all `0006-the-guards-stop-a-slip.md` asks of it. The CI step catches an approval nobody gave, once the branch is pushed.
- **An approved design must not approve the code.** The review stands on the pull request that later carries the code. `main`'s ruleset must therefore dismiss an approval when new commits arrive. `INSTALL.md` § 8 asks for that, and the doctor warns where it is missing.
- **A Target with no App starts no new story until it has one.** A feature already approved whole keeps its approval, and the other three tracks need no design approval, so both go on without the App.
- **A rejected design is found before its code, and a rejected pull request costs both.** The specification and the code merge together, so a reviewer who first objects to the design at that point sends back finished work.
- **The slicing decision must be in the spec.** Stories live in the Tracker, which a pull request does not show. Refine writes the slices and the reason for them into the feature's spec, so the operator approves them there.
- **An early story can lock in a choice that a later one overturns.** Decision records under a Target's `docs/decisions/` hold what several stories share. They limit this cost and do not remove it.
- **Two checks assume one spec per feature.** `template/scripts/hooks/guard-delivery.mjs` looks for the approval in `<feature id>.md`. `template/scripts/check-trace.mjs` reads the criteria and the test plan from the feature's one spec.
- **`plan-stories` § 2 asks for facts Refine will not have.** A story there names its protected tests and the paths it changes. Those move to the story's specification.
- **Blind tests need real interfaces.** An implementer and a test writer who share only a Markdown contract can invent different signatures. A specification must therefore commit interface files, and `beforeApprovalPaths` allows only `docs/` and `.scratch/` before approval.
- **A blind agent's worktree must start from the story's branch.** That branch holds the approved specification and the interface files, and `origin/main` does not. `template/scripts/setup-worktree.mjs` refuses a worktree cut from a commit `origin/main` does not hold, so step 3 has to change that rule. Step 2 added `--resume`, which puts a worktree cut from the trunk on the story's branch.
- **`review-feature` has no step in the diagram.** It stays until user acceptance testing takes its place.

## Order

1. Make `fan-out-work` a skill, and add the `implementer` agent. `plans/implementer-agent-plan.md` plans this step. It does not depend on the per-story design.
2. Move the slicing decision into `refine`, make specifications per story, and read a story's approval from its own branch.
3. Add the agent that writes acceptance tests blind to the implementation. It needs step 2's interface files. The operator settled three things on 2026-12-24: the implementer sees only the criterion and the results of a failing test, never the test. The operator approves the tests in the review of the finished pull request. Every story with an automated test in its plan gets a blind writer. `plans/blind-acceptance-tests-plan.md` plans this step. On 2026-12-28 the operator left out a story worked inside the dev container, where one agent still writes both: that plan says why.
4. Add risk tiers, and let AI review a low-risk change. This comes last, because tests written independently are what make it safe for no person to read a change. `plans/risk-tiers-plan.md` plans this step. The operator settled two things on 2026-12-28. AI suggests each change's tier while it is planned, by rules, and the operator confirms or overrides it. And `specify` asks for more in a contract, which this record had left open until step 3 was done. With `aiReview` on, a second GitHub App approves a story of low risk and up to 100 lines after an AI review, and no session holds its key. It is off until the operator turns it on, and `plans/ai-review-plan.md` holds the trials and the design.

## Left open

- Feature flags. The diagram puts each story behind one, and the Template never mentions them.

## Evidence

- **E1.** `plans/harness-problems-in-two-targets.md`, on the unmerged branch `docs/harness-problems-report`, problem 9: row d records one design pass over an epic's four features, and the text below the table counts 19 stories. The same table's calls hold the one of 2026-12-18 that this record replaces.
- **E2.** Claude Code's documentation, read on 2026-12-22, says that a subagent never has the `AskUserQuestion` tool. It says a subagent can launch its own, up to three layers below the main conversation, and starts in the main conversation's working directory.
- **E3.** GitHub's documentation, read on 2026-12-24, says a ruleset can dismiss a stale approval when the diff changes. It does not say what state the API then gives that review, or whether a person can approve a draft. A trial the same day answered both ([jasonroberts-tw/spec-storming#13](https://github.com/jasonroberts-tw/spec-storming/pull/13)). A person approved a draft that the App opened. With the ruleset's dismissal off, the pull request still counted as approved after a later push. With it on, the next push turned the review's state to `DISMISSED`, and the design-approval check still accepted the design.
- **E4.** A trial sweep of two stories ran on 2026-12-24, with Claude Code 2.1.353, a stand-in for GitHub and `claude-sonnet-5-6`. The session opened two draft pull requests and ended its turn, with no code written. After both were approved, each story was built on its own branch, with the approval commit before the first code commit. Two pull requests carried them. Each lane's own worktree took over its story's branch and was still there after the lane reported. The trial also showed a fault: the session launched both reviewers from one story's worktree. One of them switched that worktree to the other story's commit while the other ran the suite, so that review's green suite had read the wrong code. `fan-out-work` § 6 and the `spec-reviewer` prompt were changed the same day. A second trial the same day, on the changed prompts, launched each reviewer from its own story's worktree, one after the other. Each reviewer read the head commit it was given, switched nothing, and ran the suite on its own story's code.
- **Not verified.** Whether Codex, Copilot and OpenCode can launch a lane, which `0008-claude-code-makes-its-own-worktrees.md` also leaves open. Whether their subagents start in the parent's directory. No trial has run the risk tiers. `plans/blind-acceptance-tests-plan.md` § Evidence has the trials of blind stories, one alone and two in a sweep.
