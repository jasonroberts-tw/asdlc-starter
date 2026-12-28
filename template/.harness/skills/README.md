# Shared skills

**These skill directories are rendered for each selected CLI, together with their supporting files.** Shared `AGENTS.md` governs workflow rules; `../README.md` governs the source format.

| Directory | Role |
|---|---|
| `add-skill/` | Admit, re-pin or remove an outside skill through its checks, and list what a tracked skill's change touches |
| `add-task/` | Add, rename, or remove a public task and its gate wiring |
| `fan-out-work/` | Dispatch a locked list of ready issues to parallel worktree lanes, and integrate what they produce: for stories, after the operator approves their designs together, with a pull request each |
| `open-pr/` | Open a pull request, watch checks, and finish integration |
| `refine/` | Turn a request into a feature's confirmed use case, non-goals, acceptance criteria and stories, up to Gate 1; includes the NFR list and a worked example |
| `review-feature/` | Review a feature whose stories are closed, reconcile its spec with what shipped, and close it |
| `root-cause/` | Diagnose failures before attempting a fix; includes the source license |
| `should-i-adopt/` | Assess an adoption decision and its integration costs |
| `specify/` | Write one story's specification on its own branch, up to Gate 2: decision records, modules, contracts and the test plan; includes what a contract says, the test layers and a worked example |
| `work/` | Work an issue: verify and claim it, have a story specified, hand it to the `implementer` agent, then review, integrate and close it; includes how a story's code and tests are written by two agents blind to each other |
