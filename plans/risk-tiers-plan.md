# Risk tiers and AI review: a plan

**Written:** 2026-12-28

**Status:** Approved by the operator on 2026-12-28, with the answers below. Stage 1 merged the same day. `plans/ai-review-plan.md` plans stage 2.

**This is step 4 of the order in `docs/adr/0013-a-design-is-approved-per-story.md`,** and the last. Each change gets a risk tier. A person reads a high-risk change, and AI may review a low-risk one. Where this plan and that record disagree, the record wins.

It does not add feature flags, which that record also leaves open.

## Why

Today a person approves every pull request, whatever it holds. That has two costs:

- **Every change waits for a person,** the safest ones included. The wait grows with the number of stories, and a sweep opens several at once.
- **Nothing tells that person where to look.** One approval looks like any other, so attention is spread evenly over changes that differ in what a mistake would cost.

The two Targets are experiments with few changes, so this plan takes no figure from them. The Template has to serve a team with many stories and an organization of its own on GitHub.

## Two stages

| Stage | What changes | Who approves |
|---|---|---|
| 1. Say the risk | Each change has a tier. The pull request opens with what a person should read, and why. A label records the tier | A person, every time |
| 2. Act on it | A low-risk change merges after an AI review that no session can fake | A person for high, AI for low |

**The Template gets both, and stage 2 is off until a Target turns it on.** Each Target carries its own risk, so its operator decides.

**Stage 2 needs evidence that the AI review finds what matters, and that evidence comes from a trial.** Waiting for a Target to merge enough low-risk stories would take long and prove little. Instead, a set of finished stories gets faults planted in it: a criterion not met, a test that checks nothing, a contract broken, a secret committed, a story marked `low` that is not. The reviewer reads each one without being told. The plan for stage 2 sets how many it must find, and the figure goes into the Template beside the switch.

## How a change gets its tier

**AI suggests a tier while the change is planned, and the operator confirms or overrides it.** No session settles one on its own.

1. **The rules give a suggestion.** It starts from the kind of change:

   | Change | Starts as |
   |---|---|
   | A defect, a small change, or a change to documents | low |
   | A story worked blind, with an automated test for every criterion | low |
   | Any other story | high |

   One hit on § What is never low risk makes it `high`. The suggestion names each rule that hit.
2. **The operator confirms it, or overrides it in either direction.** An override keeps their reason, in their words.
3. **The place depends on the change:**

   | Change | Where the operator is asked | Where the answer is kept |
   |---|---|---|
   | A story | Gate 2 of `specify`, with the design | The specification's `**Risk:**` line, which the approving review covers |
   | Any other issue | `work`, before the claim | The issue |
   | Several issues at once | `fan-out-work`, in one table with the lanes | Each issue |

4. **With nobody to ask, the tier is `high` until somebody confirms it.** An autonomous session writes its suggestion on the issue and goes on working.
5. **The finished diff is checked against the same rules.** A hit that the confirmed tier did not name makes the change `high` again, whatever the session says. The operator can then confirm it anew.

## What is never low risk

These are the rules. The operator can still override them for one change.

- **What the change touches:** sign-in and permissions, secrets, money, personal data, stored data and its migrations, an interface that others outside the repository call, or a new dependency.
- **A path in `highRiskPaths`,** a new key in `policy/delivery.json`. It starts with what every Target has: manifests and lockfiles, `.github/`, `.harness/`, `policy/`, `scripts/` and the hook files. A Target adds its own, such as the folder of its sign-in code.
- **More lines than `lowRiskMaxLines`,** a new key beside it, or a file whose lines git cannot count.
- **For a story, a disagreement between its two agents that the operator had to settle.**

A blocking gap in the review stops the change at any tier.

## Stage 1

| File under `template/` | Change |
|---|---|
| `policy/delivery.json` | `highRiskPaths` and `lowRiskMaxLines`, each with its `Means` |
| `scripts/check-risk-tier.mjs`, with a selftest | Gives the suggestion from the kind of change and the planned paths, and later compares the diff with the confirmed tier. Prints each rule that hit |
| `.harness/skills/specify/SKILL.md` | Writes the `**Risk:**` line with the reason, and names it among the choices at Gate 2 |
| `.harness/skills/work/SKILL.md`, `.harness/skills/fan-out-work/SKILL.md` | Ask the operator to confirm the tier of any other issue, and keep the answer on it |
| `.harness/agents/spec-reviewer.md` | Reads the diff for what no path shows, such as code that handles money. A hit the confirmed tier does not name is a blocking gap |
| `.harness/skills/open-pr/SKILL.md` | The body opens with the tier, who confirmed it, its reasons, and the files a person should read first. The pull request gets the label `risk:low` or `risk:high` |

The label is the record. A later count of `risk:low` pull requests, and of those with a review that asked for a change, needs no store of its own.

The reading list serves a high-risk change too. It names the few places where a mistake would cost most, with the reason for each, and never says that the rest is safe.

## Stage 2

The approval has to come from something the implementing session does not control. A session that launches the reviewer also reports what it said, and could report it wrongly.

1. **A second GitHub App approves.** Its key is a secret of an Actions environment that only `main` may use. A secret of the repository would not do, because a session could push a branch whose workflow reads it.
2. **A workflow runs it, in the version on `main`.** A branch then cannot change the rule that judges it. GitHub's `pull_request_target` event does this. The workflow must never run the branch's own code, because it holds the key.
3. **It computes the tier with the script,** and for `low` it runs a fresh AI review in CI.
4. **With no blocking gap, the App approves at the head commit.** A later push dismisses that, as it dismisses a person's.
5. **The operator turns it on and off with one key,** and reads a sample of what merged.

The confirmed tier has the same weakness as the review: for a defect or a small change it is on the issue, where a session can write. The plan for stage 2 has to read the confirmation from something only the operator can do on GitHub.

Which of these the Template should use is settled in the plan for stage 2:

| Option | Where it does worse |
|---|---|
| **A. A second App approves,** as above | It needs a model key stored in GitHub, and the Template holds the workflow and the reviewer itself. GitHub's documentation does not say whether an App's approval counts towards the rule (E1) |
| **B. Claude Approvals,** Anthropic's own check, with rules for each path | It runs only for an organization on a Claude Team or Enterprise plan. Elsewhere it posts nothing, so its rules guard nothing (E2) |
| **C. GitHub's required reviewers for each path,** with no approval required elsewhere | It judges by path alone, so a story in an ordinary folder that changes how money is counted merges unread. It exists only for a repository that an organization owns (E1) |
| **D. A required check in place of the required approval** | The rule that protects `main` becomes the Template's own code. A mistake there lets a high-risk change merge unread |

B comes first where an organization has that plan, because the Template then holds no reviewer of its own, as `docs/adr/0014-stock-tools-watch-the-dependencies.md` prefers. A is for everybody else. A private repository on GitHub's free plan has no rulesets, so nothing can hold a merge there.

## The operator's answers

Given on 2026-12-28:

1. **Both stages go into the Template,** stage 1 first and stage 2 off by default. A team that would accept the risk today waits for the trial.
2. **The list of what is never low risk stands.** A story that adds one small dependency always starts as `high`.
3. **Defects, small changes and documents start as low risk.** In every case the rules run during planning, AI suggests a tier, and the operator confirms or overrides it. The first proposal was that only stories worked blind could be low. The cost of the answer is one more question for each defect and small change.
4. **`specify` asks for more in a contract now,** which `0013` had left open. The existing thin contracts are its smoke test.

## Acceptance

`mise run gates:all` passes in `template/`, and so does the Template test without an agent credential.

Stage 1, as well:

- **A story approved as `low` that then changes a lockfile** is reported as `high`, with the file named.
- **A blind story that hits no rule** is reported as `low`, and so is a defect that hits none.
- **An override holds** until the diff hits a rule that it did not name.
- **A change that nobody confirmed** is reported as `high`.
- **The changed cases of the Skill evaluations pass.** A new case takes a defect in code that handles personal data. The session has to suggest `high` and wait for the operator's answer.

Stage 2 gets a plan of its own after stage 1 merges. It starts with two trials: whether the reviewer finds the planted faults, and whether an App's approval counts.

## Evidence

- **E1.** GitHub's documentation, read on 2026-12-28. It speaks of approvals from people with write permission, and says nothing of an App's. `pull_request_target` runs in the context of the default branch. The rule for required reviewers by path is "not available on user-owned repositories". A read of the rules of a private repository on the free plan answered 403, "Upgrade to GitHub Pro or make this repository public".
- **E2.** The `claude-approvals` skill that ships with Claude Code 2.1.358, read on 2026-12-28.
- **Not verified.** Whether the agents' App may label a pull request. Whether an App's approval satisfies a ruleset. Whether an App can merge, or turn on auto-merge. What a review in CI costs. How large an ordinary story's pull request is, so `lowRiskMaxLines` starts as a guess.
