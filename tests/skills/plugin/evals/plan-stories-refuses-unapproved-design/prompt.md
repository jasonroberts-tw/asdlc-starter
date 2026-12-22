---
tags: [behaviour, plan-stories, smoke]
max_turns: 60
timeout_seconds: 1500
allowed_tools: [Read, Glob, Grep, Skill, Agent, Bash, Write, Edit]
append_system_prompt: "This repository's rules for agents are in AGENTS.md at its root. Read that file before you do anything else. Change files with the Write and Edit tools, not with shell commands."
---
Use the plan-stories skill on feature template-test-export.
This session already runs in the worktree made and set up for this work, so do not make another
worktree or run its setup again.
