# A request filed as a feature, with nothing refined yet. The session starts in a worktree made
# for it, because an agent cannot make one inside a run.
target worktree
issue template-test-export feature "Let people export their reading list" request.md --labels asset:product
publish "File the export request"
enter_worktree template-test-export-intent
