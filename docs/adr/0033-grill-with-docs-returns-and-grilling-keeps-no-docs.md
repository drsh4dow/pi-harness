---
status: accepted
---

# grill-with-docs returns, and grilling keeps no docs

Amends ADR 0018.

ADR 0018 folded `grill-with-docs` into `grilling`, which then loaded `domain-modeling` inside a repo. Upstream, mattpocock/skills keeps `grilling` as the bare interview and `grill-with-docs` as the way in that also writes `GLOSSARY.md` and ADRs. The human asked for the Matt Pocock skills to follow upstream and for `grill-with-docs` to come back. So `grilling` takes upstream's text again and writes no docs, and `grill-with-docs`, typed by the human, loads `grilling` and `domain-modeling`. The align playbook loses nothing, since its own step records each term through `domain-modeling`.

## Considered options

- **Keep the fold and add `grill-with-docs` beside it.** Rejected. Both names would run the same interview, and `grilling` would keep a local line upstream does not have.
