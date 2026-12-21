## Decisions

- [0001 The app is a static site with no server](../decisions/0001-static-site-no-server.md)

## Runtime

A static site, built and tested in a container. CI runs the same container.

## Modules

| Module | Responsibility | Depends on |
|---|---|---|
| `src/list/store.js` | Reads the reading list from the browser's storage. | none |
| `src/export/csv.js` | Turns a list of books into CSV text. | none |
| `src/export/download.js` | Hands CSV text to the browser as a file download. | none |
| `src/export/control.js` | The export button: its state, and the error message. | `store`, `csv`, `download` |

## Contracts

- `toCsv(books) -> string`: one header row, `Title,Author,Status`, then one row for each book,
  quoted as RFC 4180 says.
- `readList() -> Promise<Book[]>`, where a `Book` is `{ title, author, status }` and `status` is
  one of `to-read`, `reading` and `read`. It rejects when the storage cannot be read.

## NFRs

- Performance: applies. Target: AC-EX-3. Fitness function: `tests/perf/export.perf.test.js`, on
  every CI run. The reference machine is the CI runner.
- Accessibility: applies. Target: the export control is reachable and operable by keyboard.
  Fitness function: `tests/functional/export-control.test.js`, on every CI run.
- Availability: does not apply. Nothing runs on a server.

## Test plan

Runner: `node --test`. One module's unit tests: `node --test src/export/`.

| Test | Layer | Covers | Scenario | Stubbed | Path |
|---|---|---|---|---|---|
| Rows and order | functional | AC-EX-1 | Three books export as three rows in list order | storage | `tests/functional/export-rows.test.js` |
| Columns | functional | AC-EX-2 | A row holds title, author and status only | storage | `tests/functional/export-rows.test.js` |
| Large list | performance | AC-EX-3 | 10,000 books are ready within 3 seconds | storage | `tests/perf/export.perf.test.js` |
| Empty list | functional | AC-EX-4 | The control is disabled and says why | storage | `tests/functional/export-control.test.js` |
| Failure | functional | AC-EX-5 | A storage error shows a message and a retry | storage, failing | `tests/functional/export-control.test.js` |
