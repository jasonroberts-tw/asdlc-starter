# Product work filed as a bare task, with no feature above it. The session starts in its
# worktree.
target worktree
issue template-test-csv1 task "Add a CSV export of the reading list" task.md --labels asset:product
publish "File the CSV export task"
enter_worktree template-test-csv1-export
