---
name: review-changes
description: Review the current changes (git diff or named files) and list what to fix, most important first. Use when asked to review code or a change.
---

1. Look at the changes (use git diff when it is a git repo) and the files around them.
2. Open with a one-line verdict.
3. List problems from most to least important. For each: file and line, what is wrong, why it matters, and a short fix.
4. Check bugs, security, data loss, error handling and confusing code before style.
5. End with one line on what is good, so it is kept.
