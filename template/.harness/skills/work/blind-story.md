# A story worked blind

The `work` skill § 4 sends a story here. The `implementer` writes the code and the `test-writer` the planned
tests, at the same time and each blind to the other, because one agent that writes both puts the same
misreading into both. `scripts/blind-agents.mjs` runs each in a container of its own, and its header gives
the commands. For such a story launch neither agent in any other way, write no code or test yourself, and
never tell one what the other wrote.

## 1. Start both

1. Write one brief for both under `.scratch/`: the issue as `bd show` prints it, since neither agent can
   reach the tracker, the paths of the story's specification and its feature's spec, and what the `work`
   skill § 1 verified, with the source of each claim.
2. Run `node scripts/blind-agents.mjs start <story id> --brief <file>`, with the worktree clean and its head
   at the commit of the `specify` skill § 9 that holds the interface files.
3. Run `wait <story id>`, again while it exits 3. It takes up to nine minutes a time: give the command longer
   than that, or a smaller `--seconds`.

Until every planned test has passed, run no server from this worktree and push nothing but a changed
specification (§ 2): an agent can reach both.

When `start` says that Docker does not run, or that there is nothing to sign in with, tell the operator what
it asks for, and wait. In an autonomous session, note it on the issue, leave the issue open and stop. MUST
NOT go on without the containers on your own, because nothing in the result would show that one agent had
checked itself. Two cases do go on without them, as the `work` skill § 4 hands over any other issue: the dev
container, which has no Docker, and an operator who says to.

When it says that `blindMaxStories` is reached, `remove` a story whose pull request only waits for its merge.
A later `start` goes on from that story's record.

## 2. Collect, and read both reports

`collect <story id>` puts both agents' commits on this branch, and prints where their reports are. File each
follow-up they name. Then, by the status of each:

- **`done`**, both: go to § 3.
- **`needs a decision`.** Put the question and its options to the operator. Send the answer with
  `send <story id> <agent> <file> --operator`, then `wait` and `collect` again. An answer that changes the
  specification goes through the `specify` skill § 9 first. Then send both agents the changed text, since
  their clones hold the old one.
- **`blocked`.** Note what it waits for on the issue, and report to the operator.

In an autonomous session a question goes into a note, and the issue stays open. An agent that ended with no
report is sent on with `send`.

## 3. Run the joined tests

Run the planned tests and the unit tests here. Keep the result of the first run in `.scratch/`, since it is
the only one that no message of yours had touched. Fix nothing yourself. For each failure read the
criterion, the contract, the test and the code, and pick one:

| What you find | What you send |
|---|---|
| The code breaks the criterion | To the `implementer`: the criterion's id, the input, the result it asks for and the one the code gives. No test code, path or stack trace |
| The test asks for what no criterion or contract says | To the `test-writer`: the words of the specification the test goes beyond. Nothing of the code |
| The text can be read both ways, or the agent holds to its reading | Nothing. The operator decides, as § 2 says of a question |

Two agents that disagree may both have read the text fairly, so MUST NOT pick a winner on the third row.
Go to the operator too when you would now blame the side you had cleared of the same failure.

Send with `send <story id> <agent> <file>`, then `wait`, `collect` and run the tests again. `send` counts the
rounds, and refuses the one after `blindMaxRounds` (`policy/agent-workflows.json`). Then give the operator a
table: for each test still failing, the criterion, what the test expects, what the code does, and what you
decided in each round. They may choose a side, change the specification, or let the implementer see the test.

## 4. Gate

When every test passes, run `mise run gates:all`, rebase onto `origin/main` and gate again, since neither
agent could do either. What a red gate names goes to the agent that wrote the file, sent with `--review`.
Go on at the `work` skill § 6.

## 5. What changes in the rest of the `work` skill

- **§ 6, the review.** Tell the `spec-reviewer` that the story was worked blind, and pass it your own gates'
  results, and the mutation command and score of the implementer's report. A gap goes to the agent that wrote
  the file, sent with `--review`, in words that show nothing of the other's work. Then § 3 and § 4 again.
- **§ 7, the pull request.** After the planned tests, its body gives the result of the first joined run, what
  each round changed, and each decision of the operator's.
- **§ 8, the close.** After the merge, `node scripts/blind-agents.mjs remove <story id>`, run in the primary
  checkout, deletes the containers. They stay until then, because a review can still send either agent back.
