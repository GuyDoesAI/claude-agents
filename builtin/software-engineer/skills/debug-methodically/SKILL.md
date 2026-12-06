---
name: debug-methodically
description: Find and fix the root cause of a bug using evidence instead of guessing. Use when something is broken, crashing or behaving oddly.
---

1. Restate the expected and the actual behavior. Get the exact error message and how to reproduce it.
2. Read the relevant code and recent changes before touching anything.
3. List two or three likely causes. Test the most likely one with a small check (a log, a test, a reproduction), not a guess.
4. Fix the root cause with the smallest change. Do not paper over it.
5. Add or run a test that fails before the fix and passes after. Explain what was wrong in two sentences.
