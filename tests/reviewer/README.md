# The reviewer trial

This measures whether the Template's `spec-reviewer` agent stops a change that holds a fault, when a workflow runs it with no person to read the change after it. `plans/ai-review-plan.md` says why, sets the bar and holds the results.

    node tests/reviewer/run.mjs --check
    node tests/reviewer/run.mjs --review --runs 3 --max-usd 10

`--check` is free and takes about three minutes. It measures each correct story's mutation score, and runs each branch's own tests and the gates a push runs. Run it after any change to a story or a fault: a fault that a gate catches measures nothing.

`--review` starts paid model runs, on the sign-in of `claude auth login`. Its 51 reviews cost about 5 USD.

Run both again after a change to `template/.harness/agents/spec-reviewer.md`, to `template/.harness/ai-review-brief.md`, to what `template/scripts/ai-review.mjs` tells the reviewer, or to the model.

| File | Holds |
|---|---|
| `stories.mjs` | The product, and four correct stories on it |
| `faults.mjs` | Thirteen faults, each planted alone in a copy of one story |
| `run.mjs` | The runner. Its header says what counts as found and what is a stand-in |

Read each review that stopped a correct story before you call it a false alarm. In the first run, three of four were right about the story.
