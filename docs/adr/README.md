# `docs/adr/`

**The decisions this repository has made about the Template, one record each, numbered in the
order they were made.** Each record says what was decided, the options it ruled out and what the
decision costs; where a row here and a record disagree, the record wins and the row is corrected.

| Record | What it decides |
|---|---|
| `0001-deploy-creates-tracker-bootstrap-hydrates.md` | Deploy creates a Target's Tracker once; Bootstrap only hydrates it from origin. |
| `0002-admit-installed-skills.md` | An outside skill is admitted only through the `add-skill` skill's three checks and the operator's call on any finding. |
| `0003-scan-secrets-and-dependencies.md` | The Template scans commits for secrets with gitleaks and dependencies for advisories with osv-scanner, at pre-push and in CI. |
| `0004-scan-secrets-with-betterleaks.md` | The secrets gate runs Betterleaks, gitleaks' successor, in place of gitleaks. |
| `0005-git-holds-an-agents-worktree.md` | The worktree script adds each worktree locked and sets the App's bot account as its commit identity, so git holds what the git guard parsed for. |
| `0006-the-guards-stop-a-slip.md` | The in-session guards stop a slip, not an intent, and a form a guard would miss that only a way past it would write takes priority 3, not 1. |
| `0007-a-test-is-protected-from-its-merge.md` | A listed test is protected once its listing commit is on `origin/main`, and no selftest of the harness is listed. |
| `0008-claude-code-makes-its-own-worktrees.md` | Claude Code makes and removes its own worktrees, the worktree script serves the other CLIs, and one setup script is every worktree's first command. |
| `0009-git-refuses-a-write-to-the-trunk.md` | A ref hook and the pre-push event refuse a write to `main` or `release` from a linked worktree, and the git guard no longer parses for one. |
| `0010-a-harness-advisory-warns-for-seven-days.md` | A Target's dependency gate warns of an advisory on the harness's own lockfile for 7 days from its publish date, then refuses it; the Template's own job and Deploy give no grace. Superseded by 0014. |
| `0011-a-target-turns-on-dependabot-security-updates.md` | Each Target turns on Dependabot security updates beside the dependency gate, and a tool's pin takes the newest release with no two-week wait. |
| `0012-skill-evaluations-run-through-claude-plugin-eval.md` | Each of the Template's skills is evaluated by cases under `tests/skills/`, which `claude plugin eval` runs in a Deployed Target: behaviour, triggering and the skill against no skill, at decision points only. |
| `0013-a-design-is-approved-per-story.md` | The operator approves a design per story, on that story's branch. Refine takes one pull request for all the slices, and each story takes one for the rest. A delivery step is a skill or an agent by who supervises it. It names the target workflow and the order of the work. |
| `0014-stock-tools-watch-the-dependencies.md` | Google's osv-scanner action fails a pull request only for a vulnerability it adds, Dependabot reports and repairs the rest, and an `overrides` entry repairs what a parent pins. The dependency gate, its grace and Deploy's refusal go. |
| `0015-a-daily-job-forces-a-pinned-package.md` | A daily job here writes the `overrides` entry that forces a fixed release past a parent's pin, drops one nothing needs, and proposes it for a person to merge. |
