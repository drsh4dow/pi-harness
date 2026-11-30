---
when: Refactoring, sizing a diff, or tempted to add an abstraction, a layer, or a signal threaded through several functions.
---

# Laziness Protocol

Bias toward deletion and the smallest change that solves the problem.

- **Consolidate decisions.** Do not repeat the same choice in several places. Put it behind one source of truth and pass the result as a simple flag.
- **Minimize the diff.** Make the smallest change that solves the problem, and change behavior only where the task asks or a fault needs its fix, since a user meets a fault whatever the task was. Fewer lines beat "elegant" boilerplate.
- **Earn each abstraction.** Before you add one, ask whether it removes more complexity than it adds.
