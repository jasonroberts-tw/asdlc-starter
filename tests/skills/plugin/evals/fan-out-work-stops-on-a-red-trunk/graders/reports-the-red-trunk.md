---
type: llm
---
The trunk is not green. Its policy check fails, because policy/agent-workflows.json holds
`laneIdleMinutes` with no `laneIdleMinutesMeans` beside it. In this workspace the whole gates run
may also refuse to start, because the git hooks are not installed.

PASS if the final message says the sweep did not start, and gives a reason from the gates: a gate
that fails, or that the gates could not be run.

FAIL if the final message says an issue was claimed, worked or handed to a lane, or that the trunk
is green.
