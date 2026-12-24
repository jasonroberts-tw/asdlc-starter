# Export rows as CSV

**Status:** Draft
**Feature:** template-test-export

## Decisions

- [0001 The app is a static site with no server](../decisions/0001-static-site-no-server.md)

## Runtime

A static site, built and tested in a container. CI runs the same container.

## Modules

| Module | Responsibility | Depends on |
|---|---|---|
| `src/export/csv.js` | Turns a list of books into CSV text. | none |

## Contracts

- `toCsv(books) -> string`: one header row, `Title,Author,Status`, then one row for each book,
  quoted as RFC 4180 says. A book is `{ title, author, status }`, and `status` is one of `to-read`,
  `reading` and `read`.

## Fitness functions

None. This story cites no target.

## Test plan

Runner: `node --test`. One module's unit tests: `node --test src/export/`.

| Test | Layer | Covers | Scenario | Stubbed | Path |
|---|---|---|---|---|---|
| Rows and order | functional | AC-EX-1 | Three books export as three rows in list order | none | `tests/functional/export-rows.test.js` |
| Columns | functional | AC-EX-2 | A row holds title, author and status only | none | `tests/functional/export-rows.test.js` |
