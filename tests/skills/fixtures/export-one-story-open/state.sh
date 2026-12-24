# The export feature, designed whole, with two stories, one closed and one still open.
. "$SUITE/fixtures/_export/lib.sh"
target primary
export_feature "Design approved 2026-12-05" design
story template-test-export "Export rows as CSV" ../_export/story-rows.md --labels asset:product
story template-test-export "The export control" ../_export/story-control.md --labels asset:product
bd close template-test-export.1 --reason "Merged in pull request 3." >/dev/null
publish "Approve the design of the export feature (template-test-export)"
