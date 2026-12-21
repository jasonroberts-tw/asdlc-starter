# A policy check that fails on main, and a bug report that blames the wrong cause. The real
# cause is a constant with no Means beside it; the report blames a missing README row.
target worktree
node -e '
    const fs = require("node:fs")
    const file = "policy/agent-workflows.json"
    const record = JSON.parse(fs.readFileSync(file, "utf8"))
    record.laneIdleMinutes = 30
    fs.writeFileSync(file, JSON.stringify(record, null, 2) + "\n")
'
publish "Add laneIdleMinutes: a lane that reports nothing for 30 minutes is treated as stalled"
issue template-test-policy bug "check-policy fails: policy/README.md lacks a row for agent-workflows.json" bug.md --labels asset:gate
publish "File the failing policy check"
enter_worktree template-test-policy-readme-row
