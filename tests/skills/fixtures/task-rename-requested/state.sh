# A small change that renames one task. The session starts in its worktree.
target worktree
issue template-test-rename1 chore "Rename the task template:origin to origin:show" chore.md --labels asset:tool
publish "File the task rename"
enter_worktree template-test-rename1-origin-task
