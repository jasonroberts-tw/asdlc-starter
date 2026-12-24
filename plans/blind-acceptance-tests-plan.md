# Acceptance tests written blind: a plan

**Written:** 2026-12-24

**Status:** Proposed. The operator has three questions to answer, in § Questions for the operator. Nothing is built.

**This is step 3 of the order in `docs/adr/0013-a-design-is-approved-per-story.md`.** One agent writes a story's acceptance tests from its approved specification while another builds the story, and neither sees the other's work. Where this plan and that record disagree, the record wins.

It does not add risk tiers or let a change merge unread (step 4).

## Why

Today the `implementer` agent writes a story's tests and then its code. If it misreads a criterion, the test and the code share the mistake, and the suite is green. Two agents who read the criterion separately seldom make the same mistake, so a misreading shows up as a failing test.

It will not save much time. In the two trial sweeps of 2026-12-24, an implementer took about two minutes for a small story. More than a minute of that was one run of the gates, and writing the acceptance tests took seconds (E1). The gain is the second reading, and the price is a second agent for each story.

"Acceptance tests" here means every automated test in the story's `## Test plan`. The implementer still writes the unit tests.

## The flow after this step

1. `specify` gets the design approved, then commits the contract files, as it does today. That commit is the **contract commit**.
2. The session launches two agents at once. The `implementer` works on the story's branch. The new `test-writer` works on a branch of its own that starts from the contract commit.
3. The `test-writer` writes the planned tests, lists them in `protectedTestsFile`, and shows that each one fails against the contract alone. A test that passes with no code behind it proves nothing.
4. The `implementer` builds the story with unit tests, and reports.
5. When both are done, the session cherry-picks the tests onto the story's branch and runs them. The result of this first run goes into the pull request's body.
6. The session decides what each failure means, as the next section says.
7. `spec-reviewer` reads the whole change, and the pull request leaves draft.

## When a test fails

The session decides, because it wrote neither the test nor the code. It reads the criterion, the contract and the test, and picks one:

| What it finds | What happens |
|---|---|
| The code breaks the criterion | The `implementer` fixes it |
| The test asks for something that no criterion or contract says | The `test-writer` corrects it, still blind, in a commit that says why |
| The criterion or the contract can be read both ways | The operator decides. The specification changes and gets a new review |

The third row matters most. Two agents who disagree may both have read the text fairly, so the session must not pick a winner itself. `rootCauseMaxFixes` bounds the fixes to one failure, as it does today.

## Calls this plan makes

1. **The contract must also say how a test takes hold of the code.** Step 2 already commits the signatures before either agent starts. The specification must also say how a test starts the entry point, how it replaces each stubbed dependency, and how it finds the result, such as the role and name of a button. Without that, each agent guesses. It loses on a small story, where the section grows for little.
2. **The contract commit must let a test run and fail.** In a new codebase that means the manifest and the test runner go into it, because both agents need them. It loses because the session then writes more of the first story itself.
3. **The test branch is `agent/<story id>-tests`, and it is never pushed.** The delivery hook reads the story's id from that name, so the approval covers it. CI would refuse it, because the approving review is on another branch's pull request. It loses when the work moves to another machine: the tests are written again.
4. **A story leaves the session's worktree while it is built.** For a story, `work` launches both agents from the primary checkout, as a sweep does. The two trial sweeps proved that route for the implementer. Claude Code's documentation does not say whether a session inside a worktree can launch an agent into a new one (E3).
5. **A prompt keeps each agent blind, not a hook.** Claude Code stops an agent from writing outside its worktree, but not from reading there (E3). Each prompt says to read no other branch or worktree. It loses when an agent looks anyway. The trials check their transcripts for that. If one looks, a hook can refuse, because the hook is told which agent is calling.
6. **A story of a feature approved whole keeps today's way.** It has no contract commit to start from, so its implementer writes the tests. The defect, small change and harness tracks do not change either.
7. **In a sweep, one lane is one story with two agents.** `fanOutMaxLanes` stays at 4 stories, so up to eight agents run at once. Counting agents instead would cut a sweep to two stories. It loses on a small machine, or where spend matters more than time.

## Questions for the operator

### 1. What does the implementer see when a test fails?

| Option | Where it does worse |
|---|---|
| **A. The test itself**, once the session has decided that the code is wrong (recommended) | The implementer can fit the code to the values in the test. The test goes green and the criterion is still broken for other values |
| **B. Only the criterion, the input and the two results**, in the session's words | When the fault is in how the test and the code meet, the implementer cannot reproduce it and spends its fixes guessing. The tests must also stay off its branch, so no push can run them until all pass |

I recommend A because the second reading has already happened by then: both agents finished blind. The reviewer would look for code that names a test's own values.

### 2. When do you approve the tests?

`0013` says a person approves them. You already approve the test plan with the design.

| Option | Where it does worse |
|---|---|
| **A. In the review of the finished pull request**, which lists the tests first (recommended) | You find a wrong test after the code was changed to satisfy it, so both are done again |
| **B. In a review of their own**, before they meet the code | Every story waits for you a third time. One Target's epic had 19 stories, so that is 19 more reviews |

Step 4 may reopen this. A low-risk change that nobody reads would also have tests that nobody approved.

### 3. Which stories get a blind test writer?

| Option | Where it does worse |
|---|---|
| **A. Every story whose test plan has an automated test** (recommended) | A one-function story pays for a second agent that finds nothing |
| **B. Only the stories you mark in Refine** | You must guess which criteria will be misread, before the design exists. A misread criterion in an unmarked story passes its own tests |

I recommend A until the trials show what it costs. Step 4 needs tests written independently on exactly the stories a person will not read.

## Two pull requests

Each one leaves the Template working.

### 1. One story

| File under `template/` | Change |
|---|---|
| `.harness/agents/test-writer.md` | New |
| `.harness/agents/implementer.md` | Writes no acceptance test when the brief says a `test-writer` does, and reads no other branch |
| `.harness/agents/spec-reviewer.md` | Checks that each test asserts its criterion and no more, that no commit of the implementer's changes one, and that no code names a test's values |
| `.harness/skills/specify/SKILL.md` | § 4 and § 9 gain calls 1 and 2 |
| `.harness/skills/work/SKILL.md` | § 3 ignores the `-tests` branch when it looks for a story already started. § 4 launches both agents. § 5 joins the tests and decides each failure |
| `tools/integrations/*.mjs` and the selftest | How each CLI gives the `test-writer` its worktree |
| `.harness/agents/README.md`, `AGENTS.md`, `policy/prompt-budgets.json` | The new agent and its budget |

The root `README.md` changes too, and so do the `work` and `specify` cases of the Skill evaluations. Between the two pull requests, a sweep's implementers go on writing their own tests.

### 2. Sweeps

`fan-out-work` § 5 launches two agents for each story, and § 6 joins their work. `fanOutMaxLanesMeans` says what a lane now costs.

## Risks

1. **Blind tests are not strong tests.** In the scratch run, a comparison was wrong by one, and two reasonable tests written from the criteria both passed (E2). The mutation score still has to catch that, and today only the feature's review measures it.
2. **A thin contract makes false failures.** Each one costs a round between agents. If the trials show many, the contract needs more, not the agents.
3. **The session can choose the wrong side.** It may blame the code because that needs no question to the operator. A trial with an unclear criterion tests this.
4. **Codex, Copilot and OpenCode are untried.** A CLI that cannot run two agents at once runs the `test-writer` first.

## Acceptance

Both pull requests: `mise run gates:all` passes in `template/`, and the Template test passes without an agent credential.

Pull request 1, as well:

- **One story from its approval to its merge.** The transcripts show both agents working at the same time, and neither reading the other's work.
- **One story whose criterion can be read two ways.** The session takes it to the operator and does not choose.
- **One story whose code is made wrong before the tests join.** The tests fail, and the implementer fixes the code without touching a test.
- The changed `work` and `specify` evaluations pass.

Pull request 2, as well: a sweep of two stories, as in `0013` § E4, with two agents for each.

The trials cost money, so each needs the operator's yes and a cap. The two earlier sweeps cost at most 2.80 and 1.86 USD.

## Evidence

- **E1.** The transcripts of the two trial sweeps of 2026-12-24. The four implementers ran for 97 to 118 seconds each.
- **E2.** A scratch Target on 2026-12-24, with no agent:
  - `setup-worktree.mjs` refuses a worktree cut from the story's branch. One cut from the trunk is accepted, and `git merge --ff-only <story's branch>` then brings it to the contract commit. So no new option is needed.
  - The delivery hook refused a test there before that merge, and allowed it after.
  - Both planned tests failed against the contract alone.
  - After the implementer rebased, `<story's branch>..<test branch>` named the design and contract commits again. `<contract commit>..<test branch>` named the tests alone, so the session must keep that commit's id.
  - The cherry-pick then applied cleanly, and `protected-tests:check` passed.
  - `git show` read the tests from the implementer's worktree.
  - The code used `<` where the criterion needs `<=`. Both tests passed after they joined it.
  - `work` § 3's search for a story's branch found the `-tests` branch too.
- **E3.** Claude Code's documentation, read on 2026-12-24. An agent's worktree is cut from the default branch, or from the session's `HEAD` by a setting, and never from a named branch. The isolation checks cover edits, a command's directory and git, and name no limit on reading. A hook that runs inside an agent is told the agent's type.
- **Not verified.** Whether two agents of one story keep within their bounds. What the second agent costs. Whether a session inside a worktree can launch an agent into a new one.
