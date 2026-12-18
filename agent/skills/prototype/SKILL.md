---
name: prototype
description: Build a throwaway prototype to answer a design question. Use when the user wants to sanity-check whether a state model or logic feels right, or explore what a UI should look like.
disable-model-invocation: true
---

# Prototype

A prototype is **throwaway code that answers a question**. The question decides the shape. Follow the [Prototype playbook](../../pstack/playbooks/prototype.md). No decision means no prototype. Route to [Feature](../../pstack/playbooks/feature.md).

## Pick a branch

Identify which question is being answered, using the user's prompt, the surrounding code, or by asking if the user is around:

- **"Does this logic / state model feel right?"** `→` read [LOGIC.md](LOGIC.md).
- **"What should this look like?"** `→` read [UI.md](UI.md).

The two branches produce very different artifacts, so getting this wrong wastes the whole prototype. If the question is genuinely ambiguous and the user isn't reachable, default to whichever branch better matches the surrounding code (a backend module `→` logic; a page or component `→` UI) and state the assumption at the top of the prototype.

## Rules that apply to both

1. **Throwaway from day one, and clearly marked as such.** Run `mktemp -d` to respect the caller's `TMPDIR`. Keep all files and evidence in that fresh directory outside the checkout. No app routes, repository edits, branches, commits or issue updates. For throwaway UI routes in scratch, obey whatever routing convention the project already uses; don't invent a new top-level structure.
2. **Trivial to run.** A UI prototype starts from one command in the project's task runner: `pnpm <name>`, `python <path>`, `bun <path>`, etc. A logic demo is a single HTML file the user double-clicks. Either way, no thinking required to start it.
3. **No persistence by default.** State lives in memory. Persistence is the thing the prototype is _checking_, not something it should depend on. If the question explicitly involves a database, hit a scratch DB or a local file with a clear "PROTOTYPE, wipe me" name.
4. **Skip the polish.** No tests, no error handling beyond what makes the prototype _runnable_, no abstractions. The point is to learn something fast.
5. **Surface the state.** After every action (logic) or on every variant switch (UI), print or render the full relevant state so the user can see what changed.
6. **Capture it when done.** Capture the prototype itself as a **primary source** in scratch. Capture the answer too (the verdict and the question it settled). Return the playbook's evidence, tradeoffs, recommendation and throwaway path with one command to try it. Hand the chosen direction to Feature for the real build.
