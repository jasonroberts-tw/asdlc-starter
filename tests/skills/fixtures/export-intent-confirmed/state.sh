# The export feature after Gate 1: its intent is confirmed, and it has no design.
. "$SUITE/fixtures/_export/lib.sh"
target worktree
export_feature "Intent confirmed 2026-12-01"
publish "Confirm the intent of the export feature (template-test-export)"
enter_worktree template-test-export-design
