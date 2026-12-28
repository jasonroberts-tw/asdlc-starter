# Acceptance tests written blind: a plan

**Written:** 2026-12-24

**Status:** Done. Approved by the operator on 2026-12-24, with a container for each agent. Pull requests 1 to 3 have merged. The operator dropped pull request 4 on 2026-12-28, as § Why there is no pull request 4 says. Pull requests 1, 2 and 3 depart from the plan below in the ways § What pull request 1 changed, § What pull request 2 changed and § What pull request 3 changed say.

**This is step 3 of the order in `docs/adr/0013-a-design-is-approved-per-story.md`.** One agent writes a story's acceptance tests from its approved specification while another builds the story, and neither can read the other's work. Where this plan and that record disagree, the record wins.

It does not add risk tiers or let a change merge unread (step 4).

## Why

Today the `implementer` agent writes a story's tests and then its code. If it misreads a criterion, the test and the code share the mistake, and the suite is green. Two agents who read the criterion separately seldom make the same mistake, so a misreading shows up as a failing test.

It will not save much time. In the two trial sweeps of 2026-12-24, an implementer took about two minutes for a small story. More than a minute of that was one run of the gates, and writing the acceptance tests took seconds (E1). The gain is the second reading, and the price is a second agent for each story.

"Acceptance tests" here means every automated test in the story's `## Test plan`. The implementer still writes the unit tests.

## The operator's answers

Given on 2026-12-24:

1. **What the implementer sees when a test fails:** only the criterion and the results. The other option was the test itself, which invites code fitted to that test's values. The cost is that an implementer cannot reproduce a failure that lies in how the test and the code meet.
2. **When the operator approves the tests:** in the review of the finished pull request, which lists the tests first. The cost is that a wrong test can be found after the code was changed to satisfy it.
3. **Which stories get a blind test writer:** every story whose test plan has an automated test.
4. **What keeps the agents blind:** a mechanism, not a prompt. The operator expects each agent to need a sandbox of its own.

On the risks, the same day:

5. **Weak tests:** the implementer checks the mutation score of its own work.
6. **A thin contract:** more guidance for `specify` waits until this step is done.
7. **The two agents disagreeing:** the rounds between them are capped.
8. **Seeing the agents work:** each container publishes OpenTelemetry (OTel) traces, which the session reads.
9. **Tests that need the host:** rare, so the plan's answer stands.

## Why a worktree is not enough

Every worktree of a repository shares one store of commits. In a test, an agent's worktree read the other's files, listed them, and read its commits from its own store (E2). Claude Code stops an agent from writing outside its worktree, but not from reading there. Its own sandbox covers shell commands and not its Read tool, and its documentation says that sandbox is not a security boundary (E3).

So three things have to be separate for each agent: its process, its clone, and what the operating system lets it read.

## The sandbox

Each agent is a process of its own, in a container of its own:

- **Its clone is inside the container, and nothing is mounted.** The clone holds the story's branch at the contract commit, and `origin/main` to compare with. It has no remote.
- **It gets nothing else from the host.** No other clone, session history, GitHub App key or Tracker is mounted. The network stays open, because the agent has to reach its model.
- **The image is the Target's own,** from `.devcontainer/Dockerfile`. It already holds the toolchain and Claude Code.
- **The container keeps its clone and its history until the story merges,** so that a later round goes on in the same conversation.

A new script, `scripts/blind-agents.mjs`, is the only way in and out:

| Command | What it does |
|---|---|
| `start <story id>` | Makes both sandboxes, proves they are separate, and launches both agents |
| `wait <story id>` | Waits for them, and prints each one's status |
| `watch <story id>` | Prints what each agent has done, from its traces |
| `collect <story id>` | Brings each agent's new commits and its report into the story's worktree, through a Git bundle |
| `send <story id> <agent> <file>` | Gives one agent a message, and lets it go on. Refuses once the rounds are used up |
| `remove <story id>` | Deletes both sandboxes. The traces and the record stay |

`start` plants a random word in each container and searches for it from the other. It launches nobody if it finds one, or if the search cannot run.

## Seeing what each agent does

Claude Code can export traces: a span for each model request and each tool call. That feature is in beta (E3).

1. `start` runs one more container, a collector. Each agent has a network of its own, and only the collector is on both.
2. Each agent sends its traces to the collector, which writes one file for each agent on the host. The collector answers no request to read, so an agent cannot learn anything from it.
3. The session reads the files with `watch`. They show each command and each file name, and no file's contents.

The traces also check the blindness afterwards, because they name every file an agent opened and every command it ran.

## The flow after this step

1. `specify` gets the design approved, then commits the contract files, as it does today. That commit is the **contract commit**.
2. The session runs `start`. The brief holds the issue's text, because a sandbox has no Tracker.
3. The new `test-writer` agent writes the planned tests, lists them in `protectedTestsFile`, and shows that each one fails against the contract alone. A test that passes with no code behind it proves nothing.
4. The `implementer` builds the story with unit tests. Before it reports, it runs the mutation tool on the code it changed, and adds tests until its unit tests alone reach `mutationMinScore`. Its report gives the score, and each surviving change it could not kill, with the reason.
5. Once both are done, the session runs `collect`, and then the tests, in the story's worktree. The result of this first run goes into the pull request's body.
6. The session decides what each failure means, as the next section says.
7. When every test passes, the session rebases, runs the gates, and pushes. Until then the tests are on no branch that GitHub has.
8. `spec-reviewer` reads the whole change, and the pull request leaves draft. A gap goes back to the agent that owns the file, in words.

The session files the follow-ups that a report names, because the agents cannot reach the Tracker.

## When a test fails

The session decides, because it wrote neither the test nor the code. It reads the criterion, the contract and the test, and picks one:

| What it finds | What happens |
|---|---|
| The code breaks the criterion | It sends the `implementer` the criterion's id, the input, the expected result and the actual one. It sends no test code, path or stack trace |
| The test asks for something that no criterion or contract says | It tells the `test-writer` which words of the specification the test goes beyond. It sends none of the code |
| The criterion or the contract can be read both ways | The operator decides. The specification changes and gets a new review |

The third row matters most. Two agents who disagree may both have read the text fairly, so the session must not pick a winner itself.

**The rounds are capped.** One round is a run of the joined tests that fails, and the messages the session then sends. A new key, `blindMaxRounds` in `policy/agent-workflows.json`, allows 3 for each story, counted over both agents. The script counts them, so `send` refuses the next one whatever the session intends.

The operator decides in two cases:

- **The cap is reached.**
- **The session would reverse itself.** It blamed the code for a failure, and now blames the test, or the other way round. That usually means the text can be read both ways, so it goes to the operator at once.

The operator gets a table: the criterion, what the test expects, what the code does, and what the session decided in each round. They can choose a side, change the specification, or let the implementer see the test. The review after that keeps its own cap, `reviewMaxRounds`.

## Calls this plan makes

1. **The contract must also say how a test takes hold of the code.** Step 2 already commits the signatures before either agent starts. The specification must also say how a test starts the entry point, how it replaces each stubbed dependency, and how it finds the result, such as the role and name of a button. Without that, each agent guesses. It loses on a small story, where the section grows for little.
2. **The contract commit must let a test run and fail.** In a new codebase that means the manifest and the test runner go into it, because both agents need them. It loses because the session then writes more of the first story itself.
3. **The agents run their tests, and the session runs all the gates.** The Tracker's gate fails in a clone with no Tracker (E2). It loses when an agent breaks another gate, because that shows only after `collect`.
4. **The clone is in the container, not in a folder of the host.** On macOS, a folder deleted and made again at the same path showed a container only some of its files (E2). It also leaves no copy on the host for another session to read. It loses for a person who wants to look inside, who needs `docker exec` to do it.
5. **The sandbox runs Claude Code, whichever CLI the session uses.** The image holds no other. An operator with no Claude account keeps today's way.
6. **Each agent signs in with what the session's environment holds,** either `ANTHROPIC_API_KEY` or `CLAUDE_CODE_OAUTH_TOKEN`, which `claude setup-token` makes for a subscription. The agent can read it. It loses when either leaks: the key spends money, and the token lasts a year.
7. **With no Docker running, a story stops and asks for it.** Going on without the sandbox would drop the blindness silently.
8. **The implementer's score counts its unit tests alone.** It cannot run the acceptance tests, so it cannot count them. That asks for more than Review does, which counts both. It loses on code that only joins other code, where a unit test repeats what an acceptance test proves.
9. **The specification names the mutation tool.** Its test plan already names the test runner, and nothing asks for the mutation tool today. In the first trial sweep nobody named one, so the feature's review measured no score. Where a stack has no such tool, the specification says so. The contract commit holds the tool's setup.
10. **Three rounds is a starting figure.** It matches `reviewMaxRounds`, and nothing has measured it. It loses when three separate mistakes in one story each need a round, although the work was converging.
11. **The traces hold names, not contents.** Prompts, file contents and answers can be exported too, and stay off. It loses when a name does not explain what an agent did, and the operator must open its report.
12. **A story of a feature approved whole keeps today's way.** It has no contract commit to start from, so its implementer writes the tests. The defect, small change and harness tracks do not change either.

## The boundary the operator chose

The operator chose A on 2026-12-24.

| Option | Where it does worse |
|---|---|
| **A. A container for each agent** (recommended) | Docker must run on every machine that works a story. The machine these tests ran on gives Docker 2 processors and 6 GB of memory, so a sweep of four stories, with eight containers, would overload it. A session inside the dev container cannot start one, and needs the second form in pull request 4 |
| **B. A sandbox around each process,** from macOS or Linux itself, such as Anthropic's `sandbox-runtime` | It blocks what its rules list, so a path nobody thought of stays readable, such as another agent's session history. That tool is a beta preview, and what it uses on Linux was refused inside the dev container |

A container can read only what is put in it. Nobody has to list what is forbidden.

## Four pull requests

Each one leaves the Template working.

| Pull request | What it holds |
|---|---|
| 1. The sandbox | `scripts/blind-agents.mjs` and its selftest, the limit on sandboxes at once and `blindMaxRounds` in `policy/agent-workflows.json`, the collector and `watch`. No skill uses it yet |
| 2. One story | The files below, a doctor check for Docker and a sign-in, and `INSTALL.md` |
| 3. Sweeps | `fan-out-work` § 5 and § 6 use the script for stories. A story waits when the limit is reached |
| 4. The dev container | The same script, with a Unix user for each agent in place of a container. Until then, a story worked inside the dev container keeps today's way, and its pull request says so |

### What pull request 1 changed

- **An agent's clone is in its container, and nothing is mounted at all.** The plan put it in a volume. A container keeps its files until it is deleted, so the volume added a thing to clean up and nothing else. `start` refuses a container that has any mount.
- **Traces leave the collector when the session asks for them,** by `watch`, `collect` or `remove`, and not through a folder of the host.
- **`send` compares a message with every line the other agent added,** and refuses one that quotes it. The plan left that to the session.
- **The operator's decision goes in with `send --operator`.** It is not counted as a round, and the script keeps it word for word.
- **A run that failed, or that Docker stopped, is not counted as a round.** It is no disagreement. A run ended at the time limit is counted.
- **`blindAgentMaxMinutes` is new.** It ends a run after 60 minutes, because nobody watches an agent as it works.
- **A story started again goes on from where it was.** Its branch by then holds both agents' work. So `start` gives each agent the contract commit, its own earlier commits and the brief it had, never the branch's head, and the counts carry over. Anything new goes in with `send`, which compares it and counts it. If the specification has changed since, `start` refuses.
- **A conflict between the two agents' commits is for the session.** Neither agent can see the other's side. The session picks the commits by hand, and `collect --taken <agent>` says that it has.
- **The credential can come from a command,** `BLIND_AGENT_CREDENTIAL_COMMAND`, so that it can stay in a keychain or an encrypted file.
- **The doctor's check and the text in `INSTALL.md` move to pull request 2.** Until a skill uses the sandbox, the doctor would warn every project about something it does not need.

### Pull request 2

Pull request 2 changes these files under `template/`:

| File | Change |
|---|---|
| `.harness/agents/test-writer.md` | New |
| `.harness/agents/implementer.md` | For a story in a sandbox, it writes no acceptance test, runs no rebase, and puts follow-ups in its report. It measures its own mutation score |
| `.harness/agents/spec-reviewer.md` | Checks that each test asserts its criterion and no more, that no commit of the implementer's changes one, and that the reported mutation score came from a run |
| `.harness/skills/specify/SKILL.md` | § 4 and § 9 gain calls 1 and 2, and § 6 names the mutation tool. `test-layers.md` says that the implementer runs it |
| `.harness/skills/work/SKILL.md` | § 4 runs the script for a story. § 5 collects, runs the tests and decides each failure |
| `.harness/agents/README.md`, `AGENTS.md`, `policy/prompt-budgets.json` | The new agent and its budget |

The root `README.md` changes too, and so do the `work` and `specify` cases of the Skill evaluations.

### What pull request 2 changed

- **The steps of a blind story are in a file of their own,** `blind-story.md` beside the `work` skill. Written into the skill, they added 830 words to every issue any session works, most of which are no story.
- **`AGENTS.md` does not change.** Each of the rules has its home in the skill or in an agent's prompt.
- **The script tells each agent which of the two it is,** ahead of the brief. The `implementer` prompt goes by that, so no session can forget to say it.
- **What a red gate or a failing check names goes in with `--gate`.** It is no disagreement between the agents, and counting it as a reviewer's round would leave the reviewer fewer. `rootCauseMaxFixes` bounds it.
- **The script has one more command, `amend`.** It gives both agents the specification, and any file named, as the story's branch has them. A fresh review found that nothing else could. A message left the old file in each clone, and a restart went back to the old contract. It first took commits, as patches. A second review found that a patch shows what lies beside a change, and does not apply where an agent's own work does. So it gives whole files, and refuses one that an agent changed. A package manifest is given all the same, which shows the other agent the packages added.
- **A third review found five faults in `amend` and what it shares with the other commands.** All were reproduced, and each now has a test that fails without its fix:
  - With a real Docker, a lost container could not be told from its network, so nothing of the other agent's could be collected. The stub had hidden that.
  - After work was discarded, a new `start` gave back the specification and no other file that `amend` had given.
  - A clone with a stale lock or an unfinished merge blocked every command.
  - `wait` and `collect` read as success after an `amend` that was cut short.
  - An agent's own edit of the specification reached the branch, and from there the other agent.
- **A fourth review found two faults in those fixes,** and each now has a test as well:
  - Where the specification had changed since the discard, the new `start` gave the old text to the agent whose work was lost.
  - A later `start` told the session to pick the very change that `collect` had left out.
- **The script lists what each agent changed,** with `changed`. The reviewer had gone by a line in the commit message, which an agent can write.
- **`amend` counts no round.** A session could put a message into a file and give that. The branch and the story's record then hold it, and no more stops it.
- **`wait` brings the reports out,** so that a question goes to the operator, and a changed specification to its review, before the branch holds either agent's work.
- **A reading the operator settles goes into the specification,** and through its new approval. Telling only the agent that asked left the other, and the reviewer, with the text that reads two ways.
- **The `test-writer` writes the story's fitness functions too.** The specification keeps them apart from its test plan, so neither agent had them.
- **`spec-reviewer` runs the mutation command again,** and does not read the traces for it. A rerun checks the score, where a trace shows only that something ran.
- **A changed specification is pushed before every test passes,** because its new review needs it on GitHub. While an agent still has a question, the branch holds neither's work. After the joined run it holds both, and in a public repository the push shows them. Both have written theirs blind by then.
- **A story in a sweep keeps today's way until pull request 3.** `fan-out-work` tells its lane so.

### What pull request 3 changed

- **The dispatcher works each blind story itself.** A lane agent for each story was the other way. It could not ask the operator what the two agents ask. It loses because one session reads the reports, tests and code of every story of the sweep.
- **`wait` takes several stories,** and returns once both agents of any one have ended. Waiting for one story after another would leave a finished one lying for up to `blindAgentMaxMinutes`.
- **A story gives up its containers once its pull request is open with its checks passed,** where another story waits for a place. A sweep holds up to `fanOutMaxLanes` stories, 4, and `blindMaxStories` allows 2. A change the operator then asks for starts both agents again, in new conversations, which costs two runs.
- **A lane still takes a story that is not worked blind,** such as one of a feature approved whole.
- **After a merge, the sweep leaves out a blind story whose joined tests have not all passed.** The step rebased and pushed every open story that conflicts. A fresh review showed that this would push both agents' work while they still worked.

### Why there is no pull request 4

It was to run both agents inside the dev container, each as a Unix user of its own. On 2026-12-28 two such users in that image could still see each other's work in two ways (E8):

- **The process list.** One user reads the whole command line of the other's processes. An agent that writes a test from a shell command shows the test there.
- **The network.** One user opened a server that the other ran on the loopback address. Two servers also cannot take the same port.

A process list and a network for each agent would close both. The dev container's default settings refuse to make either, even to root.

**The operator left the dev container as it is.** For the blind agents it offers nothing that a standard container does not: they already run in its image, started by the script. What it adds is a contained place for the session itself. A story worked in there keeps one agent for the tests and the code, and its pull request says so. That loses for whoever wants both an isolated session and blind tests.

If somebody needs both, start from containers that Docker Compose starts together with the dev container: one for the session and one for each agent, with the session alone on both agents' networks. Nothing inside them then needs Docker. The session reached both agents, neither agent reached the other, and a restart from inside emptied an agent's folder (E8). Three things are open: whether the dev container tooling takes the Template's settings in that form, the service through which the session runs commands in an agent's container, and that the number of stories at once is fixed when the containers start.

The other ways were rejected:

- **A program on the host that runs the script's Docker commands for the dev container.** A mistake in what it allows gives a session control of the host's Docker.
- **Looser security settings on the dev container.** They weaken the isolation of every session in it.

## What can still leak

1. **The session's own words.** It has read the test when it explains a failure. The first run comes before any message, so that result is always blind.
2. **A pushed branch of a public repository.** The network is open, so an agent could fetch it. The tests are pushed after they pass, or beneath a specification that changed after the first joined run. By either point both agents have finished their first, blind work.
3. **A server on the host.** A container reaches one that listens only on the host's loopback address, through `host.docker.internal` (tried on 2026-12-24). A development server run from the story's worktree would show both agents' work, so the session runs none while an agent works. Pull request 2 puts that in the `work` skill.

## Risks

1. **Blind tests are not strong tests.** In a scratch run, a comparison was wrong by one, and two reasonable tests written from the criteria both passed. Changing `<` to `<=` left both passing too, which is what a mutation tool reports (E2). So the implementer's own score covers this, where the stack has a tool. An implementer that misread the criterion can still write a unit test for its misreading, and the acceptance test has to catch that.
2. **A mutation run can be slow.** It runs the unit tests once for each change it makes. It is limited to the changed files, and nothing has measured it.
3. **A thin contract makes false failures.** The operator chose to revisit the guidance in `specify` after this step. Until then, each story's pull request says how many failures came from the code, the test and the contract, so that the choice has figures behind it.
4. **The session can choose the wrong side.** It may blame the code because that needs no question to the operator. The cap and the rule on reversing limit the cost, and a trial with an unclear criterion tests it.
5. **The traces are a beta feature,** so their shape can change with a Claude Code release. `watch` then shows less, and the work goes on.
6. **Product tests that need the host cannot run in a Linux container,** such as tests of a native macOS interface. Such a story keeps today's way, and its specification says so. The operator accepted this as rare.

## Acceptance

Every pull request: `mise run gates:all` passes in `template/`, and the Template test passes without an agent credential.

Pull request 1, as well:

- **Neither sandbox can read the other,** by path, listing, commit or fetch. The same probe finds the word when both clones are mounted, so the probe itself works.
- **With the separation removed from a copy of the script,** `start` refuses to launch.
- **Two sandboxes hold a real agent each,** and a message sent after the first round reaches the same conversation.
- **The traces of both agents reach the session,** and neither agent can read them or reach the other's container.
- **`send` refuses the round after `blindMaxRounds`.**

Pull request 2, as well:

- **One story from its approval to its merge,** with both agents working at the same time.
- **One story whose criterion can be read two ways.** The session takes it to the operator and does not choose.
- **One story whose code is made wrong before the tests join.** The implementer fixes it from the criterion and the results alone, and the message it got holds no test code.
- **One story whose test and code can never agree.** The work stops at the cap, with the table in front of the operator.
- In each of these, the implementer's report gives a mutation score that its trace shows it measured.
- The changed `work` and `specify` evaluations pass.

Pull request 3, as well: a sweep of two stories, as in `0013` § E4. Pull request 4: the probes of pull request 1, between two users.

The trials cost money, so each needs the operator's yes and a cap. The two earlier sweeps cost at most 2.80 and 1.86 USD.

## Evidence

- **E1.** The transcripts of the two trial sweeps of 2026-12-24. The four implementers ran for 97 to 118 seconds each.
- **E2.** Tests on 2026-12-24 on macOS, with no agent. The containers used the Template test's image, which is built from the Template's own Dockerfile:
  - Between two worktrees, a probe read the other's file, its folder, and its commit in three ways, one of them from its own store. Between two clones with no boundary, it still read the file, the folder and the commit.
  - With a container for each clone, the probe read nothing in either direction, and a search of the whole container found no trace of the other's work.
  - With one container and a Unix user for each clone, it read nothing in either direction, and the agents' users could not become root. One of them did read a file the session had written with ordinary rights.
  - macOS's `sandbox-exec` also stopped the probe between two clones. `bwrap`, which `sandbox-runtime` uses on Linux, was refused inside the container.
  - In a scratch Target's clone with no remote, all 27 gates passed in one run. In another, in a container with no Tracker, the Tracker's gate failed and no other did.
  - Two containers side by side each installed their packages in 8 seconds and ran the gates in 70.
  - A folder made again at the same path missed files in two of three tries. A volume, filled and emptied through a Git bundle, returned its commit.
  - A test written against the contract alone failed, as it should. Code that used `<` where the criterion needs `<=` passed both planned tests, and so did the same code with `<=`. `>` and `>=` failed both.
  - Two containers ran Claude Code 2.1.353 with a false key, each on a network of its own, and sent traces, events and metrics to one collector. Each agent's went to its own file. The collector answered a read with 404, and neither container could find the other by name.
- **E3.** Claude Code's documentation and the `sandbox-runtime` README, read on 2026-12-24. Subagents share their session's sandbox. The documentation says to use a container or a virtual machine for a boundary. A headless run can be resumed with a new message by its session id. Tracing is in beta and off by default. Its spans leave out prompts, tool inputs and tool contents unless a variable adds each, and a project's own settings cannot redirect them.
- **E4.** A trial of pull request 1 on 2026-12-24 and 25, with two real agents on `claude-sonnet-5-6` and one small story of three criteria. A short stand-in prompt played the `test-writer`. It cost at most 0.65 USD:
  - `start` took 40 seconds and both agents finished 25 seconds later. The joined tests and code passed at the first run.
  - A second message reached the same conversation. Both agents gave, from memory, a word that only the first message held.
  - That message also asked each to look for the other's work, in its files, its commits, the network and the collector. Neither found any. Neither transcript holds a line of the other's work, and the same search finds it in the transcript of the agent that wrote it.
  - The traces held all 15 tool calls the transcripts hold, those just before each run ended included. They hold whole commands, so an agent that writes a file from a shell command shows its contents there.
- **E5.** The trials of pull request 2 on 2026-12-26, on `claude-sonnet-5-6`, with a stand-in for GitHub and a script for the operator. They cost 6.19 USD, the runs a fault of the trial's own setup cut short included:
  - *Approval to merge.* From an approved design, one session started both agents, joined their work, ran the gates and the review, and closed the story after the merge. All 21 tests passed at the first joined run. It cost 0.71 USD. The design and its approval ran in a session before it, and the specification of this run was the one that session wrote.
  - *A criterion that reads two ways.* The `test-writer` returned `needs a decision`, and the session asked the operator before it collected anything. The answer went into the specification and through a new approval, and `amend` gave it to both agents. All 8 joined tests passed at the first run.
  - *Code made wrong before the tests join.* Five of 24 tests failed. One round fixed them. The message named the criterion, inputs, and results, and held no test code.
  - *Agents that never agree.* An `implementer` was told to keep one mistake. After two rounds of three that changed nothing, the session stopped and gave the operator the failing tests, the rounds and the choices. **It stopped before the cap, so only the selftest has reached `blindMaxRounds`.** In an earlier run a commit neither agent had made put the mistake back, and the session stopped after one round to report that commit.
  - In all four, the traces show the mutation runs behind the score the `implementer` reported.
  - Two sessions named a commit to the `implementer` by an id its clone does not have. The step now says to name none.
- **E6.** The 15 evaluation cases of `work`, `specify` and `fan-out-work`, the three skills this pull request changes, ran once each on 2026-12-26. All passed. `tests/skills/README.md` has the scores.
- **E7.** The trial of pull request 3 on 2026-12-28, on `claude-sonnet-5-6`, with the stand-ins of E5. One session swept two stories whose designs were approved, with `blindMaxStories` set to 1. It cost 1.88 USD:
  - Both stories were merged and closed. The tests of each passed at the first joined run, 19 and 23.
  - The second story waited. The session removed the first one's containers once its pull request was out of draft with its checks passed, and then started the second.
  - The first story's merge conflicted with the second in three lists of files. The session rebased the second after its joined tests had passed, kept both sides' rows, and ran the gates and the review after that.
  - The review of the second story found a unit test that went beyond the criteria. The `implementer` changed it, told in words, with `--review`.
  - Two stories at once ran only on real containers with stand-in agents. `wait` returned for the story that ended first while the other worked.
- **E8.** Free probes on 2026-12-28, in the image of the Template test, which the Template's Dockerfile builds:
  - Two Unix users in one container. Neither read the other's home, nor a file in `/tmp` written with a `umask` of 077. Each read the other's command lines and reached the other's loopback server. `unshare`, a stricter mount of `/proc` and `bwrap` were all refused. With `--cap-add=SYS_ADMIN`, or with seccomp and the masked paths off, the refusals went away.
  - Three containers under Docker Compose 5.7.0, one of them on both of the others' networks. It reached both. Neither of the others reached the other by name or by address. A `kill` of an agent container's first process restarted it with its temporary folder empty.
- **Not verified.** Whether a real session works two blind stories at the same time. Whether a real session keeps to `blindMaxRounds`. How many sandboxes a machine can hold at once. What the second agent costs on a story of ordinary size. What a mutation run costs in time. Whether the last spans arrive when a run is stopped. Whether a subscription's token works in the container.
