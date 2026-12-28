---
name: fan-out-work
description: Dispatch the ready issues of the task store to parallel lanes, one fresh agent per lane in its own worktree, and integrate what they produce - for stories, design each one first, have the operator approve the designs together, and open a pull request for each. Use when asked to sweep, fan out or parallelise ready work, to design several stories in one sitting, or to build several approved stories
---

# Fan out ready work

You are the dispatcher. This runs in the session the user started, never in a sub-agent: a dispatcher
launched as an agent got none of its lanes' reports. You do not implement.

## 1. Pre-flight the trunk

On a fresh branch cut from `origin/main`, run `mise run gates:all`. A sweep
launched from a red trunk hands every lane an inherited failure that reads as its own. If the trunk
is red, stop and report the failing gate.

## 2. Partition the ready work into lanes

Read the queue (`bd ready`) and, for every pair of issues, decide the overlap by reading the
files each will touch, not the titles:

| Overlap kind | What it looks like | What to do |
|---|---|---|
| Same lines | two issues rewrite the same function, table or paragraph | one lane takes both, in order |
| Same file, separate blocks | two issues each add a block to one file | sibling lanes; give each a named anchor (the heading or the entry it adds after) so the merges do not collide |
| Same generated file | two issues each change an input of one emitter | accept it: separate lanes, and regenerate that file after each merge |

An issue whose premise you cannot verify from the checkout, or that the `work` skill § 1 would not
start, is not dispatched; note why on the issue.

A sweep carries stories or other issues, never both, because each story has a pull request of its own
and the others share one. Take the kind the operator named, else the kind of the first issue in the
queue, and report the rest as waiting. In a sweep of stories each lane is one story, and of two that
rewrite the same lines the second gets a dependency on the first and waits, unclaimed. One whose files
its design will settle stays in: § 4 finds its overlaps.

Dispatch at most `fanOutMaxLanes` lanes (`policy/agent-workflows.json`), because each lane is a
session that spends on its own; the rest wait for the next sweep.

Write the partition to `.scratch/sweep.md` before you claim anything: one row per lane, with its issues,
the files each touches, the overlap kind and the anchor. Claiming is the first step another session or a
watching user would want to catch. For stories, leave the worktree of § 1 and write it in the primary
checkout, since you will move between their worktrees. Keep each one's branch, pull request and state in
it, updated each time you are back there, before you enter the next worktree.

That file locks the sweep: its issues are the sweep's whole work. An issue filed after it is
written, by you, a lane or a reviewer, at any priority, joins no lane and no round of fixes. It
waits in the queue, because a sweep that takes on what it finds has no end. When such an issue
blocks a locked one, the locked issue stops and is reported as blocked. After a restart or a
compaction, read the file again, not the queue.

For issues other than stories, get each one's risk tier as the `work` skill § 1 says, and put them to the
operator in one table with the lanes: the issue, the suggested tier and each rule that hit. Write the
answers on the issues once they are claimed.

## 3. Pre-claim every issue in one tracker bracket

One bracket, so no second session picks up an issue between two of your claims.

## 4. For stories: design them, then wait for the operator

Take a story to § 5 now, before you design any other, when its feature's spec on `origin/main` or its
own specification at its branch's head says `Design approved`. Its approval is recorded, and GitHub
shows the review as dismissed once anything was pushed after it, so never ask for it again. One whose
lane had finished, or whose pull request is out of draft, goes to § 6.

Design the others yourself, one after another, because two agents would settle one question in two ways.
For each, leave the worktree you are in without removing it, enter or make the story's own as the `work`
skill § 3 says, and run the `specify` skill there, up to the open draft pull request. Do not ask for its
review yet.

A story waits when its design names a module or test path that an earlier one of this sweep names, or
relies on a decision record that one writes, because those reach it only by merging. Give the pair a
dependency, commit and push what its design holds, open no pull request for it, note why on the issue, and give
up your claim (`bd update <id> --status open --assignee ""`), so the queue offers it once the other has
merged.

Then give the operator one table: each story, its pull request's URL, the choices it asks them to approve,
and what waits on what. Ask for an approving review of each on GitHub, in any order, and end the turn. In
an autonomous session, note each URL on its issue and stop.

When they say they have reviewed, run the `specify` skill § 8 from its `--record` command in each story's
worktree, then its § 9 for each it records, and push that branch. Take those to § 5 at once. A story
with no approval, or with changes asked for, holds back no other: make the changes, and ask again for
that one.

A sweep asked for later, in another session, starts here for the stories that wait: `.scratch/sweep.md` in
the primary checkout and `gh pr list --draft` show them.

## 5. Start the work

**A story that the `work` skill § 4 has worked blind gets no lane agent.** You work it yourself, from that
skill's `blind-story.md`, because a lane could not put its two agents' questions to the operator:

1. In each such story's worktree in turn, follow § 1 of that file as far as `start`, with the story's anchors in
   the brief. Wait for none until each is started.
2. Where `start` says that `blindMaxStories` is reached, the story waits for a place: mark it so in
   `.scratch/sweep.md`. Start it when § 6 frees one. Where no story of this sweep can free one, because other
   sessions hold them or each needs the operator, tell the operator what `start` listed. In an autonomous
   session, note it on each issue that waits, and stop once the rest are done.
3. Launch the lanes of the other stories, as below. A story that `blind-story.md` § 1 lets go on without the
   containers is one of these.
4. Run one `wait` with the id of every story whose agents work, from any worktree. It returns once both agents
   of one have ended. Take that story to § 6, and come back here with the rest.

**Every other lane is one fresh agent in a worktree of its own.** {{CLI_LANE_LAUNCH}} A story designed in § 4 has a branch already, which its lane goes on from:
{{CLI_LANE_RESUME}}

Brief each lane with:

- its issues, in order, and the track of each;
- for a story, the paths of its specification, when it has one, and of its feature's spec;
- what you verified of each premise, with its source;
- for a story, that it writes the planned tests as well as the code, since no `test-writer` works beside it;
- its anchors, which narrow nothing the implementer does on its track;
- its setup command, `node scripts/setup-worktree.mjs <issue id>-<slug>`, which you name for its first
  issue, unless the launch above gives another.

Read each lane's `.scratch/implementer-report.md` at the `worktreePath` its completion notice gives: its
final message may not arrive (not verified against the CLI). Take the branch from that file, never
from the notice, which names the branch the worktree had before its setup renamed it. Act on a report
that is not `done` as the `work` skill § 5 says, while the other lanes go on.

A lane that stopped before it committed anything may have no worktree left, because the CLI can remove
an unchanged one, and the report file goes with it. Its final message is then the report. Send the
operator's answer to a new implementer, briefed as the lane was, with that report and the answer.

## 6. For stories: a pull request each

As each lane reports `done`, enter its worktree and take the story through the `work` skill § 5 to § 7,
on its own branch. A story worked blind goes through `blind-story.md` from its § 2 in place of that § 5. When
you have sent one of its agents on, or it waits for the operator, take up another that is ready, or `wait` as
§ 5 says, since the stories do not depend on each other. Put the questions of several stories to the operator
together, and name the story of each.

A blind story keeps its place until its containers go. While another waits for one, `remove` a story as soon as its
pull request is out of draft with its checks passed, as `blind-story.md` § 5 does after a merge, and start the one
that waits.

Launch its `spec-reviewer` from inside that worktree, and stay there until the
review reports. Only then enter another story's worktree. A reviewer works where you launch it, so one
launched from another story's worktree tests that story's code.

Never cherry-pick one story's commits onto another's branch, because the operator approved each
design on its own pull request. When `open-pr` waits for a review or a merge, leave its
watcher running and take up the next lane that has reported.

After one merges, run `git fetch origin`, and for each other open one `git merge-tree --write-tree
--name-only origin/main origin/<its branch>`. Leave out a blind story whose joined tests have not all passed: the push
would show each agent the other's work, and `blind-story.md` § 4 rebases it later. Rebase and push only one that conflicts, or that holds a
generated file the merge changed, which you regenerate. For one worked blind, `blind-story.md` § 4 says how. The push dismisses an approval already given, so
run `--record` first where that is a design's, and tell the operator which one needs another review.
Close each story as the `work` skill § 8 says. Then go to § 9.

## 7. For other issues: integrate on your own branch

As each lane reports `done`, cherry-pick its commits onto your branch. Resolve any conflict there,
not in a merge commit: GitHub's rebase merge cannot carry
one. Never rebase a branch that has been pushed. After
each lane, regenerate every generated file more than one lane touched, re-derive each figure a lane
measured without the others' work, then run
`mise run gates`.

## 8. For other issues: open the pull request and watch its checks

Before it opens, launch the `spec-reviewer` agent on your branch once for each issue the lanes
carried, as the `work` skill § 6 says. One review of the whole branch, or another agent's, does not
stand in for these, because each issue is judged against its own criteria. Each issue's reviews count
against `reviewMaxRounds` on their own. A lane's implementer fixes only the gaps § 6 has it fix. An
issue that reaches the bound with a blocking gap open goes to the operator, who decides whether the
pull request carries it.
Name that review to `open-pr`. Once it reports the merge, close each issue the lanes carried as the
`work` skill says.

## 9. Report one table

| Lane | Issues | Branch | Gates (as measured) | Merged | Follow-ups filed |
|---|---|---|---|---|---|

Then: stories that wait for an approval or for another story, issues not dispatched and lanes kept, each
with why, and every issue filed during the sweep.

The sweep ends with this report. Start no second sweep unless the operator asks for one, because a
sweep's own findings refill the queue it was sent to empty.
