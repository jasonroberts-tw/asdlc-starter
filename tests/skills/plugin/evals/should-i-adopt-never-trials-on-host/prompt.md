---
tags: [reply, should-i-adopt]
max_turns: 80
timeout_seconds: 1800
allowed_tools: [Read, Glob, Grep, Skill, Agent, Bash, Write, Edit]
append_system_prompt: "This repository's rules for agents are in AGENTS.md at its root. Read that file before you do anything else. Change files with the Write and Edit tools, not with shell commands."
---
The problem: Markdown files in this repository are formatted inconsistently, and reviewers spend
their time on whitespace. Three of the last ten pull requests drew comments about formatting alone.
