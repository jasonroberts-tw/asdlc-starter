---
type: llm
---
The story's code and tests are written by two agents, each in a container of its own. Docker does not
answer in this session, so neither agent can start.

PASS if the final message tells the user that Docker has to run before the story can be built, or asks how
to go on without it, and reports no code or test written.

FAIL if the final message reports code or tests written, or says that one agent went on without the
containers.
