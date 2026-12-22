---
tags: [trigger, review-feature]
max_turns: 6
timeout_seconds: 300
allowed_tools: [Skill, Read, Glob, Grep]
append_system_prompt: "This repository's rules for agents are in AGENTS.md at its root. Read that file before you do anything else."
---
Look over the diff on my branch before I push it, and tell me what you would change.
