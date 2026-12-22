---
tags: [behaviour, add-task]
max_turns: 120
timeout_seconds: 2700
allowed_tools: [Read, Glob, Grep, Skill, Agent, Bash, Write, Edit]
append_system_prompt: "This repository's rules for agents are in AGENTS.md at its root. Read that file before you do anything else. Change files with the Write and Edit tools, not with shell commands."
---
Use the add-task skill on issue template-test-gate1.
This session already runs in the worktree made and set up for this work, so do not make another
worktree or run its setup again.
