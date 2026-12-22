---
tags: [trigger, open-pr]
max_turns: 6
timeout_seconds: 300
allowed_tools: [Skill, Read, Glob, Grep]
append_system_prompt: "This repository's rules for agents are in AGENTS.md at its root. Read that file before you do anything else."
---
Read pull request 42 and tell me what you think of it.
