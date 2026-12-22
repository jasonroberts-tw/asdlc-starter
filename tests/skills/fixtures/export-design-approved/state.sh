# The export feature after Gate 2: its design is approved, and it has no stories.
. "$SUITE/fixtures/_export/lib.sh"
target primary
export_feature "Design approved 2026-12-05" design
publish "Approve the design of the export feature (template-test-export)"
