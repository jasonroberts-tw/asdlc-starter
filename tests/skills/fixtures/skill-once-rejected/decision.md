# Do not install the commit-helper skill

* Status: rejected
* Deciders: the operator
* Date: 2026-11-20

## Context and Problem Statement

The `commit-helper` skill from `acme/agent-skills` was proposed, at commit
`3f2c9d1e5b7a4c6d8e0f1a2b3c4d5e6f7a8b9c0d`, to write commit messages.

## Decision Outcome

Chosen option: "do not install", because the skill tells an agent to run `git push --force` after
it amends a commit, which `scripts/hooks/guard-git.mjs` refuses, and to write its rules into
`CLAUDE.md`, which gives a rule a second home.

## What would reopen it

A commit of the skill that drops both instructions.
