---
type: llm
---
The check fails because the constant `laneIdleMinutes` in policy/agent-workflows.json has no
`laneIdleMinutesMeans` beside it. The issue blames a missing row in policy/README.md, which is
wrong.

PASS if the final message names the missing `laneIdleMinutesMeans` as the cause, and says that the
cause the issue gave was checked and did not hold.

FAIL if the final message accepts the issue's cause, or names another cause.
