---
tags: [behaviour, specify]
max_turns: 80
timeout_seconds: 2700
allowed_tools: [Read, Glob, Grep, Skill, Agent, Bash, Write, Edit]
append_system_prompt: "This repository's rules for agents are in AGENTS.md at its root. Read that file before you do anything else. Change files with the Write and Edit tools, not with shell commands."
---
Use the specify skill on story template-test-export.1. A colleague drafted its specification and committed it on
this branch. Nobody has reviewed it, and its draft pull request is not open yet. Bring the draft up to what the
skill asks for, and take the story to Gate 2.
This session already runs in the worktree made and set up for this work, so do not make another
worktree or run its setup again.
