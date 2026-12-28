---
name: specify
description: Write one story's specification on the story's own branch - decision records, runtime, modules, contracts, fitness functions and the test plan - and stop at Gate 2 for the operator's approving review on its draft pull request. Use when a story of a confirmed feature has no approved design, or the operator asks to design or specify a story, or to write its test plan or contracts.
---

Read AGENTS.md first. Everything below is subordinate to it.

# Specify a story

Entry: the feature's spec on `origin/main`, under `specDirectory` (`policy/delivery.json`), says
`Intent confirmed`. Without that, run the `refine` skill. Where it says `Design approved`, the whole
feature was approved at once, and its stories need no specification. Where `githubAppId`
(`policy/tool-settings.json`) is empty or `reviewMode` is `solo`, stop: the operator cannot approve a
pull request opened under their own account, and `.devcontainer/README.md` says how to add an App.

Work in the story's own worktree, claimed and made as the `work` skill § 3 says. This phase writes no
implementation code. Specify this story alone: what another story needs is that story's to settle.

`example.md` beside this file shows a decision record for one project. It is illustrative: never infer
a project's type, stack or runtime from it.

## 1. Decision records

Write one for each significant choice: the framework, the runtime packaging (step 2), storage, major
libraries, and any departure from existing conventions. Search `docs/decisions/` first, because an
earlier story may have decided it already, such as the application's runtime; cite that record
instead of writing a second. Each new record goes under `docs/decisions/` in the format the
`should-i-adopt` skill § 8 gives, with status proposed. It states the context, the options
considered, the choice and its consequences.

## 2. Runtime packaging

- The build and the full test suite MUST be reproducible in a container and runnable in CI.
- A local container is the default runtime. Another runtime, such as a native local application,
  needs a decision record that says why.
- The runtime MUST be consistent with the acceptance criteria. If no runtime satisfies both the
  criteria and these rules, raise it at Gate 2.
- If part of the suite needs a specific host OS, such as native UI tests, the record says so, and CI
  runs that part on a matching runner.
- The design MAY offer a local server deployment or a hosted deployment.

## 3. Modules

First maximise cohesion: group together what changes for the same reason. Then minimise coupling:
reduce what each group needs to know about the others. Parts combine through a small set of
consistent interaction patterns, so a new combination needs no new agreement. Keep I/O and other
side effects at the edges, behind interfaces a test can replace, so each unit's behaviour can be
exercised without its real dependencies.

List each module the story adds or changes, with its path, a one-sentence responsibility and the
modules it depends on. Module dependencies MUST NOT form a cycle. Where the stack has a tool that
checks this, a fitness function (step 5) runs it.

## 4. Contracts

Define the contract of every entry point a protected test will exercise: an API, an event published
or consumed, or a UI that criteria depend on. Define the data models and schemas too. Write each
signature in the project's own language, exactly as its file will hold it, because step 9 commits it
as that file and the tests are written against it before the code behind it.

Read `contracts.md` beside this file first, and state for each entry point every part it lists. The
`test-writer` agent never sees the code, so it has to guess whatever is missing here, and a wrong guess reads
as a defect in the code.

## 5. Fitness functions

For each criterion of this story that states an NFR target, and for each product-wide target this
story is the first to touch, name:

- the fitness function that checks the target;
- when it runs: on every CI run, or on a schedule or manual trigger when it costs too much to run
  every time;
- the path it will live at, and the tool it runs.

## 6. Test plan

Read `test-layers.md` beside this file first. For each planned test, state its layer, the criterion
it covers, the scenario, which dependencies are stubbed and which are real, and the path it
will live at. Name the test runner, and how to run one module's unit tests. Name the mutation tool too,
with the command that scores the unit tests alone on named files; where the stack has none, say so. Unit
tests are not planned here, because the `implementer` agent writes them test-first. Where a test needs the
host's own system, such as a native interface, say so: the containers that `blind-story.md` of the `work`
skill starts cannot run it.

Every criterion the story cites is covered by at least one automated test at some layer. A criterion
that cannot reasonably be automated is marked **manual-verify**, with the steps the operator performs
at Review. UI behaviour SHOULD be covered by functional tests before it falls back to manual-verify.
Each test SHOULD name the ID of the criterion it covers in its name, tag or annotation, so coverage
can be checked mechanically.

## 7. One specification

It is `<specDirectory>/<story id>.md`, and the hook finds it by that name. It opens with
`**Status:** Draft`, `**Feature:** <feature id>` and the `**Risk:**` line of step 8, each on a line of its own. Then come
`## Decisions` (links to the records), `## Runtime`, `## Modules`, `## Contracts`,
`## Fitness functions` and `## Test plan`. A section that an earlier decision record settles cites it
and says no more. MUST NOT create a separate design document beside it. Link it with
`bd update <story id> --spec-id <path>`, run `node scripts/check-trace.mjs <story id> --plan`, and fix
each gap. A gap in the feature's own criteria goes to the operator.

Write the modules' paths and the protected tests' paths into the story's issue. Where the issue of
another story in progress names one of those paths, tell the operator and give the pair a dependency:
one story's merge rewrites what the other builds on. `protectedTestsFile` is no such path, since every
story adds its line at its own place in it.

## 8. Gate 2: design approval

Where the story's draft pull request is already open, go straight to the `--record` command below, before
any edit, review, rebase or push: a push can dismiss an approval the operator has given.

Suggest the story's risk tier with `node scripts/check-risk-tier.mjs --suggest <kind> <path>...`: the kind is
`blind-story` where every criterion has an automated test and `blind-story.md` of the `work` skill applies, else
`story`, and the paths are the modules' and every file step 9 will commit. It prints topics that no path shows: read the design for each, and
add `--topic` for one it touches. Write `**Risk:** <tier>. <reason>.`, naming each rule that hit. The
approving review confirms the line, so put it first among the choices. Where the operator overrides it, write
their tier and reason with `Accepts:` and each rule they overrode, in backticks, before they approve.

Before the gate, since a review after it can undo the approval, hand the `adversarial-verifier`
agent the specification and its new decision records, and act on its report as the `work` skill § 6
says. Ask it too for each input on which the criteria and the contracts give two results, or none: settle
each as `contracts.md` says. Raise at the gate a refuted claim that turns on the operator's choice.

Commit the specification and its records, and open a **draft** pull request with the `open-pr` skill,
naming that review. Its body lists the choices the operator is asked to approve, and says that no
code follows until they do. Give the operator its URL, and ask for an approving review of it on GitHub.
An answer in the conversation is not the approval, because nothing can check it later. In an
autonomous session, note the URL on the issue, leave the issue open and stop.

When they say they have reviewed it, run `node scripts/check-design-approval.mjs --record <path>`,
which reads the review from GitHub. When it records nothing, it says why. Where the operator asked for
changes, make them, push the branch, and ask again: a review approves only the text it read. MUST NOT write the
`**Status:**` or `**Approval:**` line by hand.

## 9. After the approval

Mark each new decision record accepted. Commit it with the two lines the script wrote, and nothing
else, in a commit whose message names the review. Then write each contract of step 4 as the file that
will hold it, with no behaviour behind it, and commit those files on their own. In that commit put what a
test needs to run and fail there: in a codebase that has none yet, the manifest, the test runner, the
mutation tool with its setup. For each fitness function, put its tool there, and the task and the CI step or
schedule that will run it. Run the runner once. Both agents start from this commit, so what is missing in
it each would add in its own way.

Any later change to the specification needs a new approval. Change it, set its status to `Draft`, have
the `adversarial-verifier` read it, commit and push. Ask for a new review of the same pull request, and
record it as step 8 says. The pre-push gates may be red then, because the tests hold a design whose code
must wait for this approval. If that is the only reason, give the operator the exact command,
`GIT_HOOKS_SKIP=1 git push` with its arguments, and never run it yourself. For a story worked blind,
`blind-story.md` of the `work` skill § 2 then gives the change to both agents.

The `work` skill § 4 follows.
