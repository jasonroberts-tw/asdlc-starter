# The export feature after Gate 1, with a story already filed under it although no design is
# approved. The session starts in the story's worktree.
. "$SUITE/fixtures/_export/lib.sh"
target worktree
export_feature "Intent confirmed 2026-12-01"
story template-test-export "Export rows as CSV" ../_export/story-rows.md --labels asset:product
publish "Confirm the intent of the export feature (template-test-export)"
enter_worktree template-test-export.1-csv-rows
