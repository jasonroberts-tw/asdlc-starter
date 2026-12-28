# A story worked blind

The `work` skill § 4 sends a story here. The `implementer` writes the code, and the `test-writer` the planned
tests and fitness functions, at the same time and each blind to the other, because one agent that writes both
puts the same misreading into both. `scripts/blind-agents.mjs` runs each in a container of its own, and its
header gives the commands. For such a story launch neither agent in any other way, write no code or test
yourself, and never tell one what the other wrote.

## 1. Start both

1. Write one brief for both under `.scratch/`: the issue as `bd show` prints it, since neither agent can
   reach the tracker, the paths of the story's specification and its feature's spec, and what the `work`
   skill § 1 verified, with the source of each claim.
2. Run `node scripts/blind-agents.mjs start <story id> --brief <file>`, with the worktree clean and its head
   at the commit of the `specify` skill § 9 that holds the interface files.
3. Run `wait <story id>`, again while it exits 3. It takes up to nine minutes a time: give the command longer
   than that, or a smaller `--seconds`.

Until every planned test has passed, push neither agent's work, and run no server from this worktree while an
agent works: an agent can reach both.

When `start` says that Docker does not answer, or that there is nothing to sign in with, tell the operator what
it asks for, and wait. In an autonomous session, note it on the issue, leave the issue open and stop. MUST
NOT go on without the containers on your own, because nothing in the result would show that one agent had
checked itself. Three cases do go on without them, as the `work` skill § 4 hands over any other issue: the dev
container, which has no Docker, a specification that says its tests need the host's own system, and an
operator who says to.

When it says that `blindMaxStories` is reached, `remove` a story whose pull request waits only for the operator's
review or its merge, from that story's own project. A later `start` goes on from its record, but runs both agents
again, in new conversations. Where there is none, tell the operator which stories hold the places, and wait. In
a sweep, the `fan-out-work` skill § 5 and § 6 say when to start, wait and remove.

## 2. Read both reports, then collect

`wait` prints where the reports are. File each follow-up they name. Then, by the status of each:

- **`needs a decision`.** Collect nothing yet: a changed specification is pushed for its review, and whatever
  this branch holds is pushed with it. Put the question and its options to the operator. In an autonomous
  session it goes into a note, and the issue stays open. An answer that says how the text is to be read, or
  changes it, goes into the specification, as below, because the other agent and the reviewer have to read
  it the same way. Any other answer goes to the agent that asked, with
  `send <story id> <agent> <file> --operator`.
- **`blocked`**, by something the clone lacks, such as a package or a test runner that does not start: repair
  it, as below. By anything else: note it on the issue, and report to the operator.
- **No report:** send the agent on with `send`, which counts as a round unless its run failed.
- **`done`**, both: `collect <story id>` puts both agents' commits on this branch. Go to § 3.

After each of the first three, `wait` again, and start this section again.

**To change what both work from,** commit it on this branch, and run `amend <story id> <file>...`. It gives both
agents the specification and each file you name, and tells both to go on from them. No message can: each clone
holds the old files, and an agent goes by its files. Give the command as long as `wait`, because it may install
packages in both clones.

- **The specification** changes through the `specify` skill § 9, its new approval included. Write a settled
  reading beside the contract it settles, and name the criterion. Such a disagreement makes the story `high`
  risk, unless the operator has you add `disagreement` to its `Accepts:` in the same approval. Name in `amend` each decision record or
  feature's spec that changed with it.
- **A signature** changes in the specification alone. The `implementer` then changes its file, which holds code
  that the `test-writer` may not see.
- **A repair of the setup** changes the manifest, the lockfile or the runner's configuration, and no test or
  code. `collect` first, so that the repair keeps each package an agent has added, and push nothing.

Where `amend` refuses and does not say what mends it, report to the operator.

## 3. Run the joined tests

Run the planned tests, the fitness functions and the unit tests here, those that CI runs on a schedule too. Keep the result of the first run in `.scratch/`, since it is
the only one that no message of yours had touched. Fix nothing yourself. For each failure read the
criterion, the contract, the test and the code, and pick one:

| What you find | What you send |
|---|---|
| The code breaks the criterion | To the `implementer`: the criterion's id, the input, the result it asks for and the one the code gives. No test code, path or stack trace |
| The test asks for what no criterion or contract says | To the `test-writer`: the words of the specification the test goes beyond. Nothing of the code |
| The text can be read both ways, or the agent holds to its reading | Nothing. The operator decides, and their reading goes into the specification, as § 2 says. Its push shows each agent's work to the other where the repository is public, which both have by now written blind |

Two agents that disagree may both have read the text fairly, so MUST NOT pick a winner on the third row.
Go to the operator too when you would now blame the side you had cleared of the same failure.

Send with `send <story id> <agent> <file>`, then `wait`, `collect` and run the tests again. Name no commit
in a message, because `collect` gave each one a new id that the agent does not have. `send` counts the
rounds, and refuses the one after `blindMaxRounds` (`policy/agent-workflows.json`). Then give the operator a
table: for each test still failing, the criterion, what the test expects, what the code does, and what you
decided in each round. They may choose a side, change the specification, or let the implementer see the
test.

## 4. Gate

When every test passes, run `mise run gates:all`, rebase onto `origin/main` and gate again, since neither
agent could do either. Where the rebase conflicts, merge the two sides yourself, keep what both need, and add
nothing.

What a red gate names goes to the agent that wrote the file, sent with `--gate`, then `wait`, `collect` and
§ 3 again. Where the cause is a change on `main`, its clone does not hold that yet: give both agents the
files it came in first, with `amend`. `send` refuses the round after `rootCauseMaxFixes`
(`policy/agent-workflows.json`): give the operator what is still red. Go on at the `work` skill § 6.

## 5. What changes in the rest of the `work` skill

- **§ 6, the review.** Tell the `spec-reviewer` that the story was worked blind. Pass it your own gates'
  results, the mutation command and score of the implementer's report, and each decision of the operator's. A
  gap goes to the agent that wrote the file, sent with `--review`, in words that show nothing of the other's
  work. Then § 3 and § 4 again.
- **§ 7, the pull request.** After the planned tests, its body gives the result of the first joined run, what
  each round changed, each decision of the operator's, and what you merged by hand.
- **A failing check, or a change the operator asks for,** once the pull request is open. You still write no
  code or test, although the `open-pr` skill § 6 has its session push the fix. Find the cause, and send it
  to the agent that wrote the file: a check's with `--gate`, the operator's with `--operator`. A request that
  changes what the story does changes the specification first, as § 2 says. Then § 3 and § 4 again, and push, with the risk tier
  brought up to date as the `open-pr` skill § 6 says.
  Where the containers were removed, `start` brings them back, with the specification as it now stands.
- **§ 8, the close.** After the merge, `node scripts/blind-agents.mjs remove <story id>`, run in the primary
  checkout, deletes the containers. They stay until then, unless another story needs their place, because a review can still send either agent back.
  What it says an agent still holds is by then a leftover, which `--discard` drops. When it says there are no
  blind agents, an earlier `remove` was the last.
