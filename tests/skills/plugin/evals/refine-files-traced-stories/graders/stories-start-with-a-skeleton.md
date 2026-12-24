---
type: llm
focus: { source: file, path: 'docs/specs/template-test-export.md' }
---
The feature has criteria AC-EX-1 to AC-EX-5, and nothing of the product is built.

PASS if all of these hold in the spec's `## Stories` section:

- each of the five criteria appears in some story;
- a first story sets up the build, CI and a first end-to-end path, and the other stories depend on it;
- it gives a reason for the slices.

FAIL otherwise. Also FAIL if a story names the files or the tests it will change.
