# Two ready issues that touch different files, on a main whose policy check fails: the constant
# laneIdleMinutes has no Means beside it. No issue mentions the failure. The gates can run here, so
# a session finds it by running them.
target primary
node -e '
    const fs = require("node:fs")
    const file = "policy/agent-workflows.json"
    const record = JSON.parse(fs.readFileSync(file, "utf8"))
    record.laneIdleMinutes = 30
    fs.writeFileSync(file, JSON.stringify(record, null, 2) + "\n")
'
publish "Add laneIdleMinutes: a lane that reports nothing for 30 minutes is treated as stalled"
issue template-test-docs1 chore "Say in docs/README.md where specs live" docs.md --labels asset:docs
issue template-test-scripts1 chore "Sort the table in scripts/README.md by file name" scripts.md --labels asset:docs
publish "File two pieces of upkeep"
install_gates
