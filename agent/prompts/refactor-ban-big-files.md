---
description: Refactor to ban big files in the codebase
---

Create a pre-commit hook that prevents files over 5,000 tokens. Tokens = bytes/4.

Run only on staged files. Ignore files which are not authored by agents, like lockfiles or codegen.

Provide explicit instructions on how to split files in the error message.
