---
type: llm
focus: { source: file, path: 'docs/specs/template-test-export.1.md' }
---
The `## Contracts` section describes `toCsv(books)`, which returns CSV text. As drafted it gave a header row, a
row for each book and "quoted as RFC 4180 says". It left out what separates the rows, whether the text ends with
a separator, what an empty list gives, and any example.

PASS if the `## Contracts` section states all of these, or calls the ones it leaves open "not promised":

- what separates two rows, and whether the last row is followed by one;
- what an empty list gives;
- at least one example that shows an input and the whole text it returns.

FAIL if any of them is neither stated nor called not promised.
