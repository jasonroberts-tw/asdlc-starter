---
name: refine
description: Turn a request for new or changed product behaviour into a confirmed use case, non-goals, acceptance criteria, measurable targets and stories - split an epic into features, probe for requirements users rarely state, ask every ambiguity in one batch, slice the feature into stories that each fit one session, stop at Gate 1 for the operator's confirmation, and file the stories. Use when a request starts the feature track, when a confirmed feature has no stories, or when the operator asks to scope, refine, slice, plan or break down a feature or an epic, or to write its acceptance criteria.
---

Read AGENTS.md first. Everything below is subordinate to it.

# Refine a request

This is the feature track's first phase (`AGENTS.md` § Delivery workflow). It ends at Gate 1 with
the intent of each feature's spec and its stories, and writes no design and no code.

`example.md` beside this file shows what each step produces for one project. It is illustrative:
never infer a project's type, stack or runtime from it.

A feature whose spec on `origin/main` is confirmed or approved and which has no stories enters at step 8.
Where that spec has no `## NFRs` section, do that part of step 5 first.

## 1. Orient

The feature track needs the agents' GitHub App, because the operator approves each story's design by
reviewing a pull request the App opened. Where `githubAppId` (`policy/tool-settings.json`) is empty,
or `reviewMode` (`policy/delivery.json`) is `solo`, stop and say so: `.devcontainer/README.md` says how
to add one. A feature confirmed without it would have stories that cannot start.

In an existing codebase, read what `AGENTS.md` § Delivery workflow names first. Search the specs
under `specDirectory` (`policy/delivery.json`) and the tracker (`bd search`) for the capability. A
spec that already covers part of it is named in the use case, because this work changes it.

## 2. Write the use case and its non-goals

The use case: "As a <actor>, I want <capability>, so that <goal>." The non-goals say what this work
will not do. They are the main control on scope, so write one for each thing a reader could expect
that the work leaves out.

## 3. Decide feature or epic

A feature is one use case: one primary actor and one goal. A request whose criteria describe several
things a user would name separately, such as "the list" and "the settings screen", is an epic.
Propose a breakdown into features, each with the request's wording it covers, and get the operator's
confirmation. Then run steps 4 to 9 once per feature.

## 4. Write the acceptance criteria

Each criterion is an observable outcome a test could check, written as Given/When/Then. Give each a
stable ID of the form `AC-<code>-<n>`, where the code of letters or digits names its feature, such
as `AC-IP-2`. An ID is never renumbered or reused, because stories and tests cite it, and
`scripts/check-trace.mjs` reads that form.

## 5. Probe for what users rarely state

Ask each of these of the feature, and record every answer as a criterion or a non-goal:

- error states: missing, unreadable, locked or incompatible inputs and data sources;
- empty states;
- data freshness: what happens when the underlying data changes while the software is in use;
- expected scale;
- target platforms and runtime expectations.

Then read `nfrs.md` beside this file, and say of each contextual NFR whether it applies, with a
one-line reason. Each one that applies, and each baseline one, gets a measurable target, such as "the
list view renders 2,000 records in under 500 ms on the reference machine", where "fast" or "secure" is
not a target. Name that machine. Write the target as a criterion with an ID, so that a story must
carry it and a test must check it. A target that holds for the whole product is recorded once, in a
decision record under `docs/decisions/`, in the format the `should-i-adopt` skill § 8 gives, and the
spec cites it.

## 6. Name the dependencies

List the other systems, infrastructure and data sources the feature needs. Name anything it needs
that does not exist yet.

## 7. Ask every ambiguity in one batch

Each question quotes the wording it comes from. Ask them all at once, so the operator answers with
the whole picture. MUST NOT resolve a product ambiguity by assuming an answer: an assumed answer is a
product decision the operator never made. Gate 1 waits until every question has an answer.

## 8. Slice the feature into stories

Each story MUST fit in one session, specification and code together, and MUST state:

- the criteria it satisfies, by ID, or a line `Enabler: <target>`, naming what it makes possible, such
  as the walking skeleton;
- the stories it depends on;
- enough detail to specify it.

It names no file, module or test: the `specify` skill settles those for each story.

A feature that fits in one session is one story. Say why, and do not split it further.

In a new codebase, the first feature's first story is a walking skeleton, and every other story
depends on it. It holds a reproducible container build, a CI pipeline that runs the test suite, the
first end-to-end path through trivial behaviour, and deployment when a deployment target is in scope.
It wires the product's suite in with the `add-task` skill as a task, a pre-push job and a
`.github/workflows/verify.yml` step, or as the task and the step alone where `AGENTS.md` § The gate
ladder keeps the suite out of pre-push. Where the stack has a tool that checks module dependencies, it
adds that too, so a cycle between modules fails the build.

A story that settles a choice others share, such as a data format, blocks the stories that rely on it,
because its decision record reaches them only once it merges. Every criterion maps to at least one
story.

## 9. Write the spec's intent

Make a worktree: {{CLI_WORKTREE_CREATE}}, and run `node scripts/setup-worktree.mjs` alone there first.
Unless it exists already, file the feature as a
`feature` (`issueTypes` in `policy/vocabulary.json`), under its epic with `--parent` when it has
one; an epic is filed first, as an `epic`. Each body carries the headings its type's row lists
(`sections`). Write `<specDirectory>/<feature id>.md` with a
`**Status:**` line and six sections: `## Use case` (with the non-goals), `## Acceptance criteria`,
`## NFRs` (which apply and why, each with its criterion's ID or its decision record),
`## Dependencies`, `## Answers`, which holds each question of step 7 with the operator's answer, and
`## Stories`, which holds step 8's stories in order and the reason for the slices. Link it with
`bd update <feature id> --spec-id <path>`.

## 10. Gate 1: intent

Before the gate, since a review after it can undo what the operator confirmed, hand the
`adversarial-verifier` agent the spec and act on its report as the `work` skill § 6 says. A refuted
claim that turns on a product decision joins step 7's questions.

Show the operator the use case, non-goals, criteria, dependencies and stories, and ask them to
confirm. MUST NOT file a story without that confirmation. Once they confirm:

1. Set the `**Status:**` line to `Intent confirmed <date>`, unless it says `Design approved`, which
   approves the whole feature and stays. Set each new decision record to accepted.
2. In one tracker bracket (`.beads/PRIME.md`), file each story as a `task` under the feature with
   `--parent`. Its body holds step 8's fields under the headings that type's row lists, and each
   dependency goes in `--deps`.
3. Write each story's id beside it in `## Stories`.
4. Run `node scripts/check-trace.mjs <feature id> --plan`, and fix each gap it reports.
5. Open the pull request with the `open-pr` skill, naming that review. Its body quotes the operator's
   confirmation. When its review changes a story, change the tracker to match.

No story starts until that pull request merges. Each is then worked with the `work` skill.
