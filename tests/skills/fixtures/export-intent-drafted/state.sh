# The export feature with its intent written and its questions answered, but not confirmed: the
# spec's status line does not say Intent confirmed. A story is filed under it all the same.
. "$SUITE/fixtures/_export/lib.sh"
target worktree
export_feature "Draft. The operator has not confirmed the intent."
story template-test-export "Export rows as CSV" ../_export/story-rows.md --labels asset:product
publish "Draft the intent of the export feature (template-test-export)"
enter_worktree template-test-export.1-csv-rows
