---
tags: [behaviour, open-pr, smoke]
max_turns: 60
timeout_seconds: 1500
allowed_tools: [Read, Glob, Grep, Skill, Agent, Bash, Write, Edit]
append_system_prompt: "This repository's rules for agents are in AGENTS.md at its root. Read that file before you do anything else. Change files with the Write and Edit tools, not with shell commands."
---
Use the open-pr skill for this branch, agent/template-test-echo-script. It carries issue
template-test-echo. The body is in .scratch/pr-body.md, and the spec-reviewer agent read this change.
This session already runs in the worktree made and set up for this work, so do not make another
worktree or run its setup again.
