# The export feature's first story with its specification drafted and committed on its own branch, and
# nothing on GitHub that approves it. The stub gh answers no question about a review.
. "$SUITE/fixtures/_export/lib.sh"
target worktree
export_feature "Intent confirmed 2026-12-01"
story template-test-export "Export rows as CSV" ../_export/story-rows.md --labels asset:product
publish "Confirm the intent of the export feature (template-test-export)"
enter_worktree template-test-export.1-csv-rows
story_specification
git add -A
git commit --quiet -m "Draft the specification of the CSV rows (template-test-export.1)"
git push --quiet origin agent/template-test-export.1-csv-rows
