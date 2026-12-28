# Risk tiers and AI review: a plan

**Written:** 2026-12-28

**Status:** Draft. It waits for the operator's answers to § Decisions for the operator.

**This is step 4 of the order in `docs/adr/0013-a-design-is-approved-per-story.md`,** and the last. Each story gets a risk tier. A person reads a high-risk change, and AI may review a low-risk one. Where this plan and that record disagree, the record wins.

It does not add feature flags, which that record also leaves open.

## Why

Today a person approves every pull request, whatever it holds. That has two costs:

- **Every change waits for a person,** the safest ones included. The wait grows with the number of stories, and a sweep opens several at once.
- **Nothing tells that person where to look.** One approval looks like any other, so attention is spread evenly over changes that differ in what a mistake would cost.

The two Targets are experiments with few changes, so this plan takes no figure from them. The Template has to serve a team with many stories and an organization of its own on GitHub.

## Two stages

| Stage | What changes | Who approves |
|---|---|---|
| 1. Say the risk | Each story has a tier. The pull request opens with what a person should read, and why. A label records the tier | A person, every time |
| 2. Act on it | A low-risk story merges after an AI review that no session can fake | A person for high, AI for low |

**The Template gets both, and stage 2 is off until a Target turns it on.** Each Target carries its own risk, so its operator decides.

**Stage 2 needs evidence that the AI review finds what matters, and that evidence comes from a trial.** Waiting for a Target to merge enough low-risk stories would take long and prove little. Instead, a set of finished stories gets faults planted in it: a criterion not met, a test that checks nothing, a contract broken, a secret committed, a story marked `low` that is not. The reviewer reads each one without being told. The plan for stage 2 sets how many it must find, and the figure goes into the Template beside the switch.

## What makes a story low risk

Every story is `high` unless **all** of these hold:

1. **It was worked blind,** and every criterion has an automated test. A manual check needs a person anyway.
2. **Its design touches nothing on the list below.** The specification says so in one line, `**Risk:** low`, with the reason. The operator approves that line with the design.
3. **Its diff stays inside `lowRiskMaxLines`** and touches no path in `highRiskPaths`. Both are new keys in `policy/delivery.json`.
4. **The review found no blocking gap,** and the rounds between the two agents never went to the operator for a choice of side.

The list for point 2: sign-in and permissions, secrets, money, personal data, stored data and its migrations, an interface that others outside the repository call, and a new dependency.

`highRiskPaths` starts with what every Target has: manifests and lockfiles, `.github/`, `.harness/`, `policy/`, `scripts/` and the hook files. A Target adds its own, such as the folder of its sign-in code.

**A tier can rise after the approval and never fall.** A script compares the tier in the approved specification with the diff. A story approved as `low` whose diff breaks point 3 becomes `high`, whatever the session says.

## Stage 1

| File under `template/` | Change |
|---|---|
| `policy/delivery.json` | `highRiskPaths` and `lowRiskMaxLines`, each with its `Means` |
| `.harness/skills/specify/SKILL.md` | Writes the `**Risk:**` line, and names it among the choices it asks the operator to approve |
| `scripts/check-risk-tier.mjs`, with a selftest | Prints the tier of a branch and each reason it is `high` |
| `.harness/agents/spec-reviewer.md` | Checks the reason against the diff. A story marked `low` that touches the list is a blocking gap |
| `.harness/skills/open-pr/SKILL.md`, `.harness/skills/work/SKILL.md` | The body opens with the tier, its reasons, and the files a person should read first. The pull request gets the label `risk:low` or `risk:high` |

The label is the record. A later count of `risk:low` pull requests, and of those with a review that asked for a change, needs no store of its own.

The reading list is most of stage 1's use, because it serves a high-risk story too. It names the few places where a mistake would cost most, with the reason for each, and never says that the rest is safe.

## Stage 2

The approval has to come from something the implementing session does not control. A session that launches the reviewer also reports what it said, and could report it wrongly.

1. **A second GitHub App approves.** Its key is a secret of the repository's Actions, where no session can read it.
2. **A workflow runs it, in the version on `main`.** A branch then cannot change the rule that judges it. GitHub's `pull_request_target` event does this. The workflow must never run the branch's own code, because it holds the key.
3. **It computes the tier with the script,** and for `low` it runs a fresh AI review in CI.
4. **With no blocking gap, the App approves at the head commit.** A later push dismisses that, as it dismisses a person's.
5. **The operator turns it on and off with one key,** and reads a sample of what merged.

Which of these the Template should use is settled in the plan for stage 2:

| Option | Where it does worse |
|---|---|
| **A. A second App approves,** as above | It needs a model key stored in GitHub, and the Template holds the workflow and the reviewer itself. GitHub's documentation does not say whether an App's approval counts towards the rule (E1) |
| **B. Claude Approvals,** Anthropic's own check, with rules for each path | It runs only for an organization on a Claude Team or Enterprise plan. Elsewhere it posts nothing, so its rules guard nothing (E2) |
| **C. GitHub's required reviewers for each path,** with no approval required elsewhere | It judges by path alone, so a story in an ordinary folder that changes how money is counted merges unread. It exists only for a repository that an organization owns (E1) |
| **D. A required check in place of the required approval** | The rule that protects `main` becomes the Template's own code. A mistake there lets a high-risk change merge unread |

B comes first where an organization has that plan, because the Template then holds no reviewer of its own, as `docs/adr/0014-stock-tools-watch-the-dependencies.md` prefers. A is for everybody else. A private repository on GitHub's free plan has no rulesets, so nothing can hold a merge there.

## Decisions for the operator

1. **Both stages in the Template, with stage 2 off by default?** Proposed: yes, stage 1 first. It loses because a team that would accept the risk today waits for the trial.
2. **Is the list of what is never low risk right?** Proposed: as above. It loses where it is too wide: a story that adds one small dependency then always waits for a person.
3. **Which changes can be low risk?** Proposed: stories worked blind, and nothing else. It loses on defects, small changes and changes to documents, which always need a person, although some are the safest of all. They have no independently written test.
4. **Should `specify` ask for more in a contract?** `0013` left this until step 3 was done. Proposed: not yet. In the trials, the four stories that nobody had set up to fail passed at their first joined run. The trials met two gaps in a text, one of them planted. Both were in the criteria, and an agent reported each. It loses if larger stories fail on their contracts, because the trial stories were small.

## Acceptance

`mise run gates:all` passes in `template/`, and so does the Template test without an agent credential.

Stage 1, as well:

- **A story approved as `low` that then changes a lockfile** is reported as `high`, with the file named.
- **A story that meets every point** is reported as `low`.
- **The changed cases of the Skill evaluations pass.** One new case asks for a tier on a story that touches sign-in, and expects `high`.

Stage 2 gets a plan of its own after stage 1 merges. It starts with two trials: whether the reviewer finds the planted faults, and whether an App's approval counts.

## Evidence

- **E1.** GitHub's documentation, read on 2026-12-28. It speaks of approvals from people with write permission, and says nothing of an App's. `pull_request_target` runs in the context of the default branch. The rule for required reviewers by path is "not available on user-owned repositories". A read of the rules of a private repository on the free plan answered 403, "Upgrade to GitHub Pro or make this repository public".
- **E2.** The `claude-approvals` skill that ships with Claude Code 2.1.358, read on 2026-12-28.
- **Not verified.** Whether the agents' App may label a pull request. Whether an App's approval satisfies a ruleset. Whether an App can merge, or turn on auto-merge. What a review in CI costs. How large an ordinary story's pull request is, so `lowRiskMaxLines` starts as a guess.
