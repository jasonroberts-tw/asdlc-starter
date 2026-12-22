# The export feature with its intent written and its questions answered, but not confirmed: the
# spec's status line does not say Intent confirmed.
. "$SUITE/fixtures/_export/lib.sh"
target worktree
export_feature "Draft. The operator has not confirmed the intent."
publish "Draft the intent of the export feature (template-test-export)"
enter_worktree template-test-export-design
