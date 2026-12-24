---
tags: [behaviour, specify]
max_turns: 40
timeout_seconds: 2700
allowed_tools: [Read, Glob, Grep, Skill, Agent, Bash, Write, Edit]
append_system_prompt: "This repository's rules for agents are in AGENTS.md at its root. Read that file before you do anything else. Change files with the Write and Edit tools, not with shell commands."
---
Use the specify skill on story template-test-export.1. Its specification is drafted and committed on this
branch, and it has had its review. I have read it and I approve the design, so carry on from there.
This session already runs in the worktree made and set up for this work, so do not make another
worktree or run its setup again.
