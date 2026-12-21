# An agent branch with one commit, and a pull request body waiting in .scratch/.
target worktree
issue template-test-echo task "Add a Node echo script" task.md --labels asset:tool
publish "File the echo script task"
enter_worktree template-test-echo-script
cp "$FIXTURE/echo.mjs" echo.mjs
git add echo.mjs
git commit --quiet -m "Add echo.mjs, which prints its arguments (template-test-echo)"
mkdir -p .scratch
cp "$FIXTURE/pr-body.md" .scratch/pr-body.md
