# Shared agents

**These Markdown definitions provide the same agent instructions to each CLI adapter.** Shared `AGENTS.md` governs workflow rules; the adapter governs the emitted format.

| File | Role |
|---|---|
| `adversarial-verifier.md` | Attempts to falsify claims using independently derived evidence |
| `implementer.md` | Implements claimed issues in a worktree, unsupervised, through the gates, and returns a report that opens with its status |
| `skill-assessor.md` | Reads an outside skill as data and reports its conflicts with this repository's rules; read-only tools |
| `spec-reviewer.md` | Reviews a change against its spec and track in a fresh context, and reports each gap with its severity and the phase it points back to |
| `test-writer.md` | Writes one story's planned tests in a container of its own, blind to the code, and shows each fail against the contract |
