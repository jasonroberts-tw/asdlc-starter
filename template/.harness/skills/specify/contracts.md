# What a contract says

The `specify` skill § 4 writes a contract for each entry point a protected test will exercise. Two agents then
work from it without seeing each other's work, so each settles alone whatever it leaves out, and a wrong
guess reads as a defect. Say all of this for each entry point:

| Part | What to state |
|---|---|
| Inputs | Each one's type, unit and range, with whether each end is inside it. What an empty, a missing and an out-of-range value gives |
| Terms | What counts as each thing the text relies on, where two readers could draw the line apart: a word, whitespace, a character, a day, a duplicate, equal |
| Result | Its shape, order, rounding and format, down to the last separator where a test compares text. What comes back when there is nothing to return |
| Failures | Each one a caller can meet: how it shows, such as an error's type or a status code, and what state it leaves |
| Effects | What it writes, sends or changes. What the same call does a second time, and two at once where that can happen |
| Handle | How a test starts it, replaces each dependency the plan stubs, and finds the result, such as the role and name of a button |
| Examples | For each criterion, one input with its whole result. Choose it where two readings would differ, such as on an end of a range, since a value in the middle suits both |

Where a part does not apply, leave it out. Where the story needs no answer, write **not promised**: the code may
then do either, and no test may ask for one.

Where the criteria do not give an answer that a user of the product would notice, it is the operator's: add
it to the questions at Gate 2. Settle any other yourself, and list it there among the choices.

State what a caller can see and nothing behind it. A helper, a data structure or an algorithm is the
`implementer`'s to choose, and naming one here makes a better design need a new approval.
