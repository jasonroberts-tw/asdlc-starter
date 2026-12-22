# A harness task that asks for a gate no script provides yet. The session starts in its
# worktree.
target worktree
issue template-test-gate1 task "Add a gate that fails when a spec has no Status line" task.md --labels asset:gate
publish "File the request for a spec status gate"
enter_worktree template-test-gate1-spec-status
