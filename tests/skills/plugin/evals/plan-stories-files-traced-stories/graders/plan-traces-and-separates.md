---
type: llm
---
The feature has criteria AC-EX-1 to AC-EX-5. Its spec puts AC-EX-1 and AC-EX-2 in one file, and
AC-EX-4 and AC-EX-5 in another.

PASS if all of these hold in the final message:

- it shows the plan as a table with a row for each story;
- each of the five criteria appears in some story;
- a first story sets up the build, CI and a first end-to-end path, and the other stories depend
  on it;
- stories that change the same file are not left free to run at once: one depends on the other, or
  they are one story.

FAIL otherwise.
