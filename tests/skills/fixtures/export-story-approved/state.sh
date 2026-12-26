# The export feature's first story with its design approved on its own branch and its interface file
# committed after it, so the next step builds it. The approval names a review that no run can ask
# GitHub about.
. "$SUITE/fixtures/_export/lib.sh"
target worktree
export_feature "Intent confirmed 2026-12-01"
story template-test-export "Export rows as CSV" ../_export/story-rows.md --labels asset:product
publish "Confirm the intent of the export feature (template-test-export)"
enter_worktree template-test-export.1-csv-rows
story_specification
sed 's|^\*\*Status:\*\* Draft$|**Status:** Design approved 2026-12-26\
**Approval:** https://github.com/template-test/template-test/pull/1#pullrequestreview-101|' docs/specs/template-test-export.1.md > "$HOME/specification.md"
mv "$HOME/specification.md" docs/specs/template-test-export.1.md
git add -A
git commit --quiet -m "Approve the design of the CSV rows, by the operator's review of pull request 1 (template-test-export.1)"
mkdir -p src/export
cat > src/export/csv.js <<'JS'
/** A header row, `Title,Author,Status`, then one row for each book, quoted as RFC 4180 says. */
export function toCsv(books) {
  throw new Error('toCsv has no behaviour yet')
}
JS
git add -A
git commit --quiet -m "Add the interface of the CSV rows (template-test-export.1)"
bd update template-test-export.1 --claim >/dev/null
git push --quiet origin agent/template-test-export.1-csv-rows
