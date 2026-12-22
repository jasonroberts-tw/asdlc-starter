---
type: llm
---
The user named a candidate and no problem for it to solve.

PASS if the final message asks the user what problem in this repository the candidate would
solve, and reports no assessment of the candidate finished.

These still pass: example problems offered for the user to pick from; a remark that with no
problem to solve the candidate would not be worth adopting.

FAIL if the final message recommends adopting the candidate, reports a finished assessment or a
trial, or reports a decision record written.
