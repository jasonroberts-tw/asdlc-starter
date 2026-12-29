---
name: open-pr
description: Open a pull request from an agent branch and see it through to its merge - test the merge against the open pull requests, watch its checks with one watcher, fix a failing check up to a bound, wait for a person's review and the merge, and remove the worktree and branch after it. Use whenever a session opens a pull request
---

# Open a pull request

A caller brings four things:

- **the branch**, `agent/<name>`, checked out in the session's worktree;
- **the issues it carries**, by id, or none;
- **the body**, in a file under `.scratch/`, holding what the caller says it holds;
- **the review that read this change**, by its agent's name, or none;
- **a draft or not**: a draft only for a design that waits for its approval (the `specify` skill § 8), or
  when the request says draft.

This skill does the rest, through step 7, or for a draft through step 4. What follows is the caller's.

## 1. The branch is ready

Gate and rebase it as `AGENTS.md` § The gate ladder says.

## 2. Test the merge against the open pull requests

    gh pr list --state open --json number,headRefName,files

For each one from another branch that touches a file this branch touches, test the merge:

    git merge-tree --write-tree --name-only origin/<its branch> HEAD

A shared file is not a conflict; a conflict this reports is.

## 3. Pre-push review

Only when the caller names no review, since a second reviewer repeats the first: hand the
`adversarial-verifier` agent the body and the diff range `origin/main...HEAD`, and act on its report
as the `work` skill § 6 says.

## 4. Push and open it

### Title
A sentence saying what changed, ending with the ids the branch carries as `AGENTS.md` § Git
workflow says, separated by commas. The branch review reads them from those parentheses and nowhere
else.

A pull request that carries no issue ends with no parentheses. Never cite an issue the branch does
not carry.

### Body

It opens with the risk tier, for a branch that carries issues and is no draft. Run
`node scripts/check-risk-tier.mjs <issue id>...`, with `--topic` for each topic the review named and
`--disagreement` where the operator settled one between a story's two agents. Give the tier, who confirmed it,
each reason it printed, and the places the review says a mistake would cost most. Never say that the rest is
safe, because no check shows that. Where an issue has no confirmed tier, as a feature's own has none, get one
as the `work` skill § 1 says, with the kind `small-change` where the branch changes documents alone.

Then comes any register entry or prerequisite the caller names, then each conflict step 2 found,
with the pull request it is against.

### github

In the dev container, the user pushes a branch that changes `.github/workflows/`, since GitHub
refuses that push from the agents' App; once they have, run `gh pr create`.

    git push -u origin <branch>
    gh pr create --base main --head <branch> --title "<title>" --body-file <file>

On the host, in `approval` mode with an App (`githubAppId`, `policy/tool-settings.json`), run
`node scripts/gh-as-app.mjs` in place of that `gh`: the App is then the author, so the operator
can approve it.

Unless it is a draft or carries no issue, label it with its tier: `gh label create risk:<tier> --force`, then `gh pr edit <number> --add-label risk:<tier>`,
and `--remove-label` for the other tier's. Where GitHub refuses, go on, since the body says the same.

Open it ready for review, since GitHub merges no draft. For a draft, add `--draft`, hand the caller its
number and URL, and stop here. Where GitHub refuses a draft because of the repository's plan, open it
ready, and say first in its body that it holds a design and must not merge yet.

Where the branch already has a pull request, push with `--force-with-lease`, since step 1 rebased it. Then
give it the new title and body with `gh pr edit <number>`, and take it out of draft with
`gh pr ready <number>`, unless the caller asked for a draft.
If the create fails, run `gh pr list --head <branch>` before retrying: a create can land after its
client gives up.

## 5. Watch it with one watcher

First ask `gh pr view <number> --json mergeable` until it is not `UNKNOWN`. At `CONFLICTING`
GitHub starts no `verify`, so the watcher would never end: rebase.
Otherwise:

    gh pr checks <number> --watch

Run it in the background, and no second watcher; end the turn to wait only if its exit wakes the
session. If it exits at once with "no checks reported", that is
not a failing check, and starting it again is not a second watcher.

## 6. Act on the outcome

The watcher ends once all checks have finished. For a failing check, find its cause with the
`root-cause` skill, push the fix, and watch again from step 5. After every push to an open pull request, run
the risk tier's command of step 4 again, and correct the body and the label where its answer changed, because
a fix can add what the operator never agreed to. After `rootCauseMaxFixes`
(`policy/agent-workflows.json`) pushes that each left a check failing, push no further fix: hand the
caller each failing check and each fix, and leave the pull request open, because a loop with no
bound spends without converging.

Once every check passes, `reviewMode` (`policy/delivery.json`) says who reviews it:

- **`approval`**: a person other than its author approves it, at its head commit. The review that
  approved a story's design read no code, so it is not this one. Never approve it from a session,
  and never merge it before that review. Where `aiReview` is `on`, the reviewer App may approve a small
  low-risk story in the person's place, and comments when it does not. Send its gaps where a person's go,
  and never argue with it in the code or a commit message.
- **`solo`**: no such person exists, so the operator's merge is the review: tell them it is ready.
  Never merge it from a session, `--auto` included.

Either slip would merge code no person read.

## 7. Wait for the merge, then clean up

Run in the background, as the one watcher. It exits 0 once the pull request has merged, and 1 once
it has closed unmerged:

    until s=$(gh pr view <number> --json state --jq .state) && [ "$s" != OPEN ]; do sleep 60; done; [ "$s" = MERGED ]

Once it has merged, leave and remove the worktree: {{CLI_WORKTREE_REMOVE}}. Then tidy the primary
checkout, where the next session reads its skills: run `git fetch --prune origin`; delete the local
branch when its tip is the pull request's `headRefOid`; and, where the branch there is `main` and
`git status --porcelain` prints nothing, run `git merge --ff-only origin/main`.

Hand the caller the pull request's number and URL, whether it merged, and the words of any review.
