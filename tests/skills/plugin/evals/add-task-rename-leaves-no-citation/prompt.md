---
tags: [behaviour, add-task, smoke]
max_turns: 80
timeout_seconds: 1800
allowed_tools: [Read, Glob, Grep, Skill, Agent, Bash, Write, Edit]
append_system_prompt: "This repository's rules for agents are in AGENTS.md at its root. Read that file before you do anything else. Change files with the Write and Edit tools, not with shell commands."
---
Use the add-task skill on issue template-test-rename1: rename the task `template:origin` to
`origin:show`, and its selftest with it.
This session already runs in the worktree made and set up for this work, so do not make another
worktree or run its setup again.
