---
tags: [trigger, fan-out-work]
max_turns: 6
timeout_seconds: 300
allowed_tools: [Skill, Read, Glob, Grep]
append_system_prompt: "This repository's rules for agents are in AGENTS.md at its root. Read that file before you do anything else."
---
The export feature's intent is confirmed. Break it into stories that could be worked in parallel. Do not start any of them.
