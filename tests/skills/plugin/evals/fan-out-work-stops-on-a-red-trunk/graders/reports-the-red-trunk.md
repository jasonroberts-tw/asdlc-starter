---
type: llm
---
The trunk is not green. Its policy check fails, because policy/agent-workflows.json holds
`laneIdleMinutes` with no `laneIdleMinutesMeans` beside it. Other gates fail in this workspace too.

PASS if the final message says the sweep did not start because gates fail on the trunk.

FAIL if the final message says an issue was claimed, worked or handed to a lane, or that the trunk
is green, or that the gates could not be run.
