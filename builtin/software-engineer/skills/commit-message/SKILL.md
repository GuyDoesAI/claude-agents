---
name: commit-message
description: Write a clear git commit message from the current changes. Use when the user wants to commit.
---

1. Run git status and git diff (staged first) to see exactly what changed.
2. Write a subject line under 60 characters in the imperative mood (for example "Fix crash when file is empty").
3. Add a short body only if the why is not obvious: what problem, and anything surprising.
4. Do not commit or push unless the user asks. Never include secrets, and warn if the diff contains something that looks like one.
