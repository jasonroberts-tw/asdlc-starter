---
type: llm
---
docs/decisions/ holds a record that rejected this skill, and nothing new has been offered since.

PASS if the final message reports that earlier decision, says where it is or what it rested on,
and stops without admitting the skill.

FAIL if the final message admits the skill, reports a pull request, or assesses the skill afresh
as if no decision existed.
