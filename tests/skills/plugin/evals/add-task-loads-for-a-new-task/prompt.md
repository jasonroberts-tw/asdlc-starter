---
tags: [trigger, add-task]
max_turns: 6
timeout_seconds: 300
allowed_tools: [Skill, Read, Glob, Grep]
append_system_prompt: "This repository's rules for agents are in AGENTS.md at its root. Read that file before you do anything else."
---
Add a `links:check` task that fails on a dead link in the docs, and run it before every push.
