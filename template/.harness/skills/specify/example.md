# Specify, worked for one project: asdlc-dashboard

**Illustrative only.** This shows what the `specify` skill's steps produce for one project: a
read-only work board for a beads database, run on a Mac, whose Windows feature asks for several
native windows that remember their position and size. Never treat its platform, stack or runtime as
a default for another. Targets marked *assumed* stand in for the operator's real answers.

## Decision record sketch: runtime packaging

**Context.** The workflow's default runtime is a local container. The Windows feature requires
multiple native windows, with position and size that persist on macOS.

**Options.**

1. **Web app served from a local container, opened in a browser.** Meets the default runtime. A
   browser page can't reliably set its own window position, so the window-persistence criterion
   fails or must be reworded, and "multiple windows" becomes multiple browser windows. The container
   also needs read access to each beads database on the host, which means a bind mount per project.
2. **Desktop app shell** (Electron, Tauri, or native Swift, for example). Meets the window criteria.
   Native UI tests need a macOS CI runner. Non-UI tests can still run in a container.
3. **Option 1, with the window criteria reworded or moved to non-goals.**

**Decision.** For the operator at Gate 2.

## Fitness functions (excerpt)

For the walking skeleton, the first story to touch these targets:

| Criterion | Target | Fitness function | Runs |
|---|---|---|---|
| AC-BD-7 | The board renders 2,000 open issues in under 500 ms on the reference machine (*assumed*) | A render benchmark | Every CI run |
| AC-BD-8 | Every failure to read a database is logged with the path and the cause | A functional test asserts the log entry when the database is locked | Every CI run |
