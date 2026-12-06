---
name: write-tests
description: Add focused tests for code, covering normal use, edge cases and failures. Use when asked to test code or after a fix or feature.
---

1. Find the project's existing test framework and style and match them. Do not add a new framework without asking.
2. Test behavior, not implementation details. Cover the normal path, boundaries, bad input and error cases.
3. Keep each test small with a name that says what it proves.
4. Run the tests. If one fails, find out whether the test or the code is wrong before changing either.
5. Report what is covered and what is not.
