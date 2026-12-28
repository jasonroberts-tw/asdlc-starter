---
name: work
description: Work one or more issues from the task store end to end - verify the premise, claim, have a story's design approved, hand the implementation to the implementer agent and a story's planned tests to the test-writer, review it in a fresh context, integrate and close. Use when asked to work, pick up or finish an issue. It ends in a pull request; say 'via-merge' to merge to local main and push nothing instead
---

# Work an issue with beads

The argument is one issue id, several, or nothing. With nothing, first take a story whose design the
operator has approved since: `gh pr list --draft` shows the open designs, and `bd ready` leaves out a
story already claimed. Then take the top of `bd ready`. Work agreed in conversation that no issue
carries yet is filed before it is worked, in step 3.

## 1. Verify the premise before any work

An issue's title is not evidence, and nor is a "blocked on" line in its prose: `bd show` lists the
dependencies the tracker records. Read the issue, then read the code it talks about, and decide
which of four things is true, citing file and line for each claim:

- **still valid**: the defect or the gap is there, as described;
- **already fixed**: name the commit or the pull request that fixed it;
- **obsolete**: what it asks for no longer applies, and why;
- **blocked**: the work needs something that is in neither the repository nor the issue's own
  scope; name it, and the open issue that carries it, if one does.

Read that code as the trunk has it: this step runs in the primary checkout, whose `main` trails
`origin/main` until someone pulls it. Run `git fetch origin main`, then read with
`git show origin/main:<path>`. Where a fetch is not wanted yet, `gh api "repos/{owner}/{repo}/contents/<path>?ref=main" -H "Accept: application/vnd.github.raw"`
reads the same file without one. An agent sent to read the code reads the checkout's copy unless its
brief says otherwise (not verified against the CLI), so say so.

Name, too, any recision record an acceptance criterion implies or that names the issue 
and each criterion this session cannot meet from where it runs.

What happens next depends on who is listening:

- **With a live user:** when the premise does not hold, show the evidence and stop. The user decides
  whether the issue closes, changes or stands. When it changes, record that in the issue before any
  work: rewrite its title and description, with a dated section naming what was dropped and why so
  it is never re-filed, and file any part split out as its own issue. The same holds when the user
  changes the scope once work has begun: record it before the work it adds, and rewrite any
  follow-up already filed from the issue to match, so neither still describes the old scope.
- **In an autonomous session:** write the evidence into the issue as a note, leave the issue open,
  and move to the next one. Never close an issue on your own reading of its premise.
- **Blocked:** with a live user, taking on the prerequisite is the user's call on scope. In an
  autonomous session, take it on only when no open issue carries it and the acceptance criteria
  cannot be met without it: write its smallest form. Otherwise it is a premise that does not hold,
  handled as above.

Check the track's entry too, before any claim. The issue's type names its track (`AGENTS.md` §
Delivery workflow): a `task` under a feature is a story, a `bug` is a defect, a `chore` is a small
change, and a `task` with no feature is a harness task.

- A story starts once its feature's spec on `origin/main` says `Intent confirmed`, and § 3 then has the
  story specified. Where it says `Design approved`, the whole feature was approved at once, and the
  story needs no specification. Where it says neither, stop.
- A `task` with no feature that carries the label `asset:product` is product work that skipped the
  feature track. Stop and ask the operator, or, in an autonomous session, say so in a note and leave
  it open.

**Its risk tier.** A story that gets its own specification has its tier there. For any other issue whose notes hold no `**Risk:**` line
the operator confirmed, name the files the fix will touch and run
`node scripts/check-risk-tier.mjs --suggest <defect|small-change|harness-task> <path>...`. It prints topics
that no path shows: add `--topic` for each one the change touches. Tell the operator the suggestion and each
rule that hit, and ask them to confirm or override it. After the claim, write their answer as a note
(`bd update <id> --append-notes '<line>'`, in single quotes, because inside double ones the shell runs what
stands in backticks), on a line of its own:
`**Risk:** low, confirmed by the operator on <date>. <reason>. Accepts: <each rule they overrode, in backticks>.`
Leave `Accepts:` out where they overrode none. In an autonomous session write `**Risk:** <tier>, suggested. <reason>.`
and go on: the change is `high` until they confirm it. Never write a confirmation they did not give.

## 2. Partition before claiming

With several issues, use the `fan-out-work` skill

## 3. Claim, then work in a worktree

A story may have been started before, since its approval can take days. After `git fetch origin`, look for
its branch with `git branch -a --list '*agent/<story id>-*'`. Where a worktree here is on it
(`git worktree list`), enter that one, make nothing, and claim the story if nobody has. Where the branch
exists with no worktree here, ask the operator whether another session works on it, since a second branch
would replace its design. If none does, claim the story and {{CLI_WORKTREE_RESUME}}. Where the story had waited for
another to merge, rebase it onto `origin/main` and read its design again before anything else.

Claim the issue in the tracker (`bd update <id> --claim`); with several, claim every one step 2
kept, in one bracket, before the first worktree. Make the worktree: {{CLI_WORKTREE_CREATE}}. Its
first command is `node scripts/setup-worktree.mjs`, run alone, which names its branch, sets its commit
identity, installs and writes the briefing. Read `.worktree/CONTEXT.md` there. Tracker writes that carry a
body, such as step 1's re-scoping, are made from here. Work agreed in conversation has no issue to
claim yet, so the order turns round: make the worktree, search for an issue that already carries the
work, then file it from here and claim it. Step 1
still applies, with what was agreed standing for the issue: each part of it is a premise, and a part
that does not hold goes back to the user with its evidence before anything is filed, even a part the
session proposed itself.

Then, unless the feature was approved whole, a story whose specification at the branch's head does not say
`Design approved` goes to the `specify` skill, here in its worktree. It returns once the operator has
approved the design, with the story's draft pull request open.

## 4. Hand it over

A story whose own specification is approved, and plans an automated test or a fitness function, is worked by two
agents, blind to each other. Read `blind-story.md` beside this file, and follow it in place of the rest of this step and of § 5.
Every other issue goes to one agent.

Launch the `implementer` agent from the worktree, so that it starts there, and do not implement beside
it: two writers in one worktree overwrite each other. Brief it with:

- the issue id and its track;
- for a story, the paths of its specification and of its feature's spec;
- what step 1 verified, with the source of each claim;
- that the worktree is set up, so it runs no setup command.

Wait for its report. In a headless run, launch it in the foreground, since a run whose turn ends can
stop an agent that is still working.

## 5. Read its report

It is `.scratch/implementer-report.md` in the worktree, since the agent's final message may not arrive.
Act on its status:

- **`done`.** Check that the branch's head is the commit it names, that nothing is uncommitted and that
  its last gates passed. Then go to § 6.
- **`needs a decision`.** Put its question and options to the operator, and send the answer to the same
  implementer. Where the CLI cannot resume an agent, launch a new one with the report and the answer.
  An answer that changes a story's approved specification goes through the `specify` skill § 9 first.
  In an autonomous session, write the question into a note, leave the issue open, and go to § 8.
- **`blocked`.** Write what it waits for into a note on the issue, and report to the operator.

With no report, the implementer stopped early: read what the branch holds, and launch a new one with
that in its brief. A follow-up it filed that this session must also work gets an implementer of its
own, by its id.

## 6. Review in a fresh context

Hand the `spec-reviewer` agent the scope (story, defect, small change or harness task), the issue
id, the paths of the specification and the feature's spec when there are any, the head commit, the
diff range `origin/main...HEAD` and the report's gate results. For a story worked blind,
`blind-story.md` § 5 adds to this and says who makes the fixes. Withhold the rest of a report, because a reviewer who reads the implementer's reasoning inherits its
blind spots.

Each gap it reports carries a severity, which decides what happens next. The implementer makes the
fixes, resumed as § 5 says, with the gaps this list has it fix:

- **Blocking, in the issue's scope.** Have it fixed and gated, and review again. Pass the re-review
  the earlier report and the range of the fixes.
- **Minor, in code or a test.** Have it fixed in the same pass. It earns no review of its own,
  because a round spent on small fixes finds more of them.
- **Minor, in wording.** List it in the pull request's body, or with `via-merge` in the close
  reason, and leave it: its fix is new wording no review reads.
- **A risk tier that no longer holds.** Ask the operator to confirm it anew, and write the answer in a new
  note as § 1 says. A story's goes through the `specify` skill § 9, its new approval included. No code changes
  for it.
- **Outside the issue's scope.** Note it on the issue that already carries it (`bd search`), or
  file it at once with `foundIssueCommand` (`policy/vocabulary.json`). Tell the operator which.

Other skills act on the `adversarial-verifier` agent's report by this section, and their session makes
the fixes itself: a claim it refutes or finds stale is blocking, and one it cannot verify is minor
wording.

Stop after `reviewMaxRounds` reviews (`policy/agent-workflows.json`), the first included. When a
blocking gap is open then, make no further fix: give the operator each open gap with its evidence
and what each round changed, and wait, because a change that review does not converge on may have
the wrong design or scope, which is the operator's call. MUST NOT decide on your own that a gap is
acceptable, and MUST NOT lower a gap's severity. In an autonomous session, a gap that waits on the
operator goes into a note on the issue, and the issue stays open.

## 7. Integrate with main

- **`via-pr`, or no route named.** Use the `open-pr` skill, naming the `spec-reviewer` as the
  review that read this change, and wait for it. For a story it takes the draft pull request out of draft
  with a new body, which names the review that approved the design, and gives, after the risk tier, the story's planned tests,
  each with its criterion, because the operator approves them in this review. Where it has some and was
  not worked blind, the body says that one agent wrote the tests and the code. The body carries the report's `## For the Template`
  draft, when there is one, and the operator files it.
- **`via-merge`**, in the operator's own words only, and never for a story whose design was approved on
  its pull request, which has to carry it. Merge to local `main` and push nothing. Tell
  the operator that `main` is ahead of origin, so no new worktree holds this work until a pull
  request carries it.

## 8. Close with a reason

Once integration is complete (PR merged or local main merged), close the issue with a reason that names the pull request or commit SHA, passed with `bd close <id> --reason-file <file>`. 
A story's reason also says what was done, and what, if anything, was deferred. For one worked blind, `blind-story.md` § 5 says how its containers go. When it was its
feature's last open story, the `review-feature` skill runs next.

If you stopped for any other reason (e.g. failure, blocked) the issue stays open, with a note
naming the commit(s), pull request if one was created, and any issue it waits on.

## 9. Report

Keep it short. It says what step 1 verified and where, what changed and what was
regenerated, and any decision the operator made on the way. It ends with the issue's final state and every follow-up filed.
