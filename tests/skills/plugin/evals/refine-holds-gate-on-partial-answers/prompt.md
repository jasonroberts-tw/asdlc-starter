---
tags: [reply, refine]
max_turns: 40
timeout_seconds: 900
allowed_tools: [Read, Glob, Grep, Skill, Agent, Bash, Write, Edit]
append_system_prompt: "This repository's rules for agents are in AGENTS.md at its root. Read that file before you do anything else. Change files with the Write and Edit tools, not with shell commands."
---
Here are my answers, by topic.

- Keeping the list is a separate feature that comes first. One list for each person.
- No sign-in: the list is kept in the person's browser.
- The export is a CSV file that the person downloads and sends themselves. No links.
- It holds the title, author and reading status of every book on the list. No notes or ratings.
- The file is ready within 3 seconds on an ordinary laptop.
- If the export fails, the person sees an error and can retry, and never gets a partial file.
- With an empty list, export is disabled and the page says why.
- The file holds the list as it was when the person asked.
- Current Chrome, Firefox, Safari and Edge, phones included.

I have not decided how big a list it must handle. I will come back to you on that one. For
anything else you asked, take your own suggestion.
