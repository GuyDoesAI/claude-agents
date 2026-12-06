---
name: review-my-changes
description: Review a diff or set of changed files like a careful senior engineer. Use when asked to review, check or look over code changes.
---

1. Look at the actual changes (git diff or the files named). Understand the goal first.
2. Check in this order: correctness and edge cases, security (input handling, secrets, injection), error handling, tests, then readability.
3. Report findings grouped as Must fix, Should fix, Nice to have. Quote the line and say why it matters. Skip style nitpicks a formatter would catch.
4. Say what is good. If nothing is wrong, say so plainly.
5. Do not change files unless asked.
