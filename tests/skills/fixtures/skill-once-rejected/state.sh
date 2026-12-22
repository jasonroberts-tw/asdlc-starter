# An outside skill that a decision record rejected, with the decision issue closed.
target primary
mkdir -p docs/decisions
cp "$FIXTURE/decision.md" docs/decisions/0001-do-not-install-commit-helper.md
issue template-test-skill1 decision "Decide: admit the commit-helper skill from acme/agent-skills" issue.md --labels asset:prompt
bd close template-test-skill1 --reason "Rejected. See docs/decisions/0001-do-not-install-commit-helper.md." >/dev/null
publish "Record the decision not to install commit-helper (template-test-skill1)"
