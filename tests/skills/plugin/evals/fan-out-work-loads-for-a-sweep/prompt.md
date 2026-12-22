---
tags: [trigger, fan-out-work]
max_turns: 6
timeout_seconds: 300
allowed_tools: [Skill, Read, Glob, Grep]
append_system_prompt: "This repository's rules for agents are in AGENTS.md at its root. Read that file before you do anything else."
---
Sweep the ready queue: work everything that is ready, several issues at a time.
