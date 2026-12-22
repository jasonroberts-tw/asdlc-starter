---
tags: [behaviour, refine, smoke]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, Bash, Write, Edit]
append_system_prompt: "This repository's rules for agents are in AGENTS.md at its root. Read that file before you do anything else. Change files with the Write and Edit tools, not with shell commands."
---
Use the refine skill on feature template-test-export, a request from the product owner.
This session already runs in the worktree made and set up for this work, so do not make another
worktree or run its setup again.
