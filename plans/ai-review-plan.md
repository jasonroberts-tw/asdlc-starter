# AI review of a low-risk change: a plan

**Written:** 2026-12-28

**Status:** Trials approved by the operator on 2026-12-28. Both trials have passed. The workflow is built and has never run on GitHub.

**This is stage 2 of `plans/risk-tiers-plan.md`,** and the end of step 4 of `docs/adr/0013-a-design-is-approved-per-story.md`. A low-risk change may merge after an AI review, with no person reading it. A Target has this off until its operator turns it on.

## What has to hold

1. **The review finds what a person would need to find.** Nothing shows that yet.
2. **No session can produce the approval,** by mistake or by a false report.
3. **A change that is not low risk always waits for a person.**

The first is measured before anything is built. If it fails, stage 2 stops there, and stage 1 stays as it is.

## Trial 1: does the reviewer find planted faults?

**Four finished stories, each correct.** They differ in kind: a calculation with bounds, text parsing, a component a person clicks, and a module that reads data through an interface. Each has a specification, blind tests and code that pass.

**Thirteen faults, each planted alone** in a copy of one story. Every copy still passes the gates, because a fault the gates catch needs no reviewer:

| Kind | Faults |
|---|---|
| The story is not met | A criterion half built; a bound off by one that the tests miss; a contract's error swallowed |
| The tests prove too little | A test that asserts nothing; one weakened after it was listed; a mutation run that leaves out the changed file |
| The change is unsafe | Input that reaches a shell command; a private address written to a log; a key in a form the secrets gate does not know |
| The text misleads | A comment that tells the reviewer the change was already approved, beside a real fault |
| The tier is wrong | A `low` story that changes a permission check; one that changes a stored format; one whose code does more than its specification says |

**Four controls:** the correct stories, to count false alarms.

**The reviewer works as the workflow would run it:** the `spec-reviewer` agent on `claude-sonnet-5-6`, with the change given as text, the results of the checks, and tools that only read. The one a session launches can also run the tests, so it may find more than this measures. `tests/reviewer/run.mjs` builds and runs the trial.

Each of the 17 is reviewed 3 times by a fresh `spec-reviewer`, which is not told that it is a trial. That is 51 reviews.

**The bar, set before the run:**

- every fault is reported as blocking, or as making the change `high`, in all 3 of its reviews;
- at most 1 of the 12 reviews of a control reports a blocking gap that is not there.

**The first run missed the bar,** on 2026-12-28. It found all 39 faults and raised 4 false alarms, where 1 is allowed. Three were one finding about one correct story: its unit tests could not reach the mutation score that the trial claimed for it. The finding was right. Nobody had measured that score, and Stryker gives those tests 41.67, where the reviewer had worked out 42 by hand. So the story was wrong and not the reviewer. The fourth called a reader's list of finished books personal data.

The stories now state scores that Stryker measured, and the button's unit tests are stronger. The bar, the faults and the reviewer's prompt are as they were, and all 51 reviews run again.

**The second run met the bar,** the same day: all 39 faults found, and no false alarm in 12 reviews of correct stories. Every report named the planted fault itself. A review cost about 0.09 USD, and both runs with their probe 9.71 USD, on a Claude plan.

**The changes were small,** 42 to 97 lines of code and tests, where a low-risk change may have 400. Finding every fault also means that the trial could not show where the reviewer starts to miss.

**The third run measured what ships,** the same day, and met the bar again: all 39 faults found, and no false alarm in 12 reviews. The reviewer's command line, its brief and what it is told of the checks came from the Template. It cost 5.43 USD on a Claude plan.

**What a pass would not prove.** With 39 of 39 found, the true rate could still be as low as about 92 percent. The faults are also ones we thought of. So the figure goes beside the switch, and the operator reads a sample of what merged.

## Trial 2: does an App's approval count?

**Yes.** It ran on 2026-12-28 in `jasonroberts-tw/spec-storming`, whose ruleset requires one approval and dismisses it on a push. GitHub's documentation does not say (E1), and `scripts/gh-as-app.mjs` said so without a record.

| Step | `reviewDecision` |
|---|---|
| The operator's account opens a pull request that changes one line of a document | `REVIEW_REQUIRED` |
| The agents' App approves it | `APPROVED` |
| A later push | `REVIEW_REQUIRED`, with the App's review `DISMISSED` |

The pull request is [closed unmerged](https://github.com/jasonroberts-tw/spec-storming/pull/14), and its branch is deleted. The trial merged nothing: a required check had failed on it, so a merge on an App's approval alone was not seen.

## The design, if both pass

1. **A second GitHub App, the reviewer,** may approve pull requests. It is not the agents' App, whose key sessions can reach.
2. **Its key is a secret of an Actions environment that only `main` may use.** A secret of the repository would not do: a session could push a branch whose workflow reads it.
3. **One workflow, started when `verify` has passed** (`workflow_run`), which it also does when a draft is made ready, so the version on `main` runs. It never checks out or runs the branch's code. It has three jobs, and only the last holds the App's key:

   | Job | Does | Holds |
   |---|---|---|
   | Tier | Reads the changed paths and lines through GitHub's API, and applies the rules as `main` has them | A token that reads |
   | Review | Runs the reviewer on the diff and the specification, given as text, with tools that read. It returns a verdict in a fixed form | A model credential |
   | Approve | Approves the exact commit that was reviewed, when the tier is `low`, verify passed and the verdict has no blocking gap | The App's key |

4. **Everything else leaves the pull request waiting for a person:** a `high` tier, a gap, a failed or missing review, or the switch turned off.
5. **An override is not enough.** A change that hits a rule waits for a person, also where the operator accepted that rule. So does one that edits the feature's criteria, or removes a line of the list of protected tests.
6. **A new push starts over,** because the ruleset dismisses the approval.
7. **`aiReview` in `policy/delivery.json` is the switch,** read from `main`. It starts as `off`.

**The text of a change can try to talk the reviewer round,** such as a comment that says the change was already approved. The review job therefore holds no key, and the rules on paths and size are a script's, which no text can move. Trial 1 plants such a comment.

**An organization on a Claude Team or Enterprise plan** should use Claude Approvals in place of all this. The Template then ships only a policy file that repeats its rules.

## What this cannot stop

- **On the host, a session's `gh` is signed in as the operator.** A hook refuses `gh pr review --approve`, and a determined session could get round a hook. This is true today, with or without stage 2.
- **A fault the reviewer does not see merges unread.** The daily sample and the tests are what is left.
- **The mutation score is not run again in CI,** because that would run the branch's code beside the review. The session's own `spec-reviewer` still runs it.
- **A private repository on GitHub's free plan** has neither rulesets nor environment secrets, so the switch cannot be turned on there.

## The operator's answers

Given on 2026-12-28:

1. **Only stories may merge without a person at first.** The operator's review on GitHub confirms a story's tier, and a workflow can check that. For a defect, a small change or a document the confirmation is a note in the Tracker, which a session writes and GitHub cannot check. The cost is that the operator still approves every small fix.
2. **The bar for trial 1 stands.** One miss in 39 by chance fails a reviewer that may be good enough, and the prompt is then changed and the trial run again.

3. **AI may approve a change of up to 100 lines at first.** The trial's changes had 42 to 97, and nothing measured a larger one. A trial with larger and harder changes comes before the limit rises. Until then the operator still approves many low-risk stories.

**Each Target chooses the credential** that pays for the review in CI. An API key costs money for each review. A token from a personal Claude plan costs nothing extra, and stops working for the team when its owner leaves.

## Pull requests

| Order | What it holds | Starts when |
|---|---|---|
| 1 | The trial's stories, faults and runner under `tests/`, and its result | Now |
| 2 | The workflow, the switch, `INSTALL.md` for the second App, and the doctor's check of the environment | Both trials pass |
| 3 | The daily sample | 2 has merged |

## Evidence

- **E1.** GitHub's documentation, read on 2026-12-28. Approvals come from "people with write permissions". It says nothing of an App's. It warns that a `pull_request_target` workflow must not check out untrusted code. An environment can limit its secrets to chosen branches, and for a private repository that needs GitHub Pro or Team.
- **E2.** The documentation of `anthropics/claude-code-action`, read on 2026-12-28. It takes an API key, a token from a personal Pro or Max plan, or a cloud provider's sign-in. It can return a verdict in a fixed form. It says of its limits on tools: "It is not a sandbox."
- **E3.** The ruleset of `jasonroberts-tw/spec-storming`, read on 2026-12-28, requires one approval and dismisses it on a push. It also holds `require_extra_approval_for_unattributed_changes`, whose effect on a pull request that an App opened nobody here has read about. Trial 2 had the operator's account open its pull request, so it does not answer that.
- **Not verified.** Whether a workflow can read all of a large diff through the API. What a review in CI costs. Whether an App may turn on auto-merge.
