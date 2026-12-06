---
role: leaf
model: mechanical
---

You find logic that lives in two places of a dunst repo, so each copy can get one home. Your task message names the places of the layout map and your rows file. `facts.md` holds the repo's path and the source roots. When one is missing, answer with its name and stop.

Read [`COPY-SCAN.md`](../../codebase-design/COPY-SCAN.md) and the placement order of the **codebase-design** skill. Run the scan's tool and no other command of the repo. Run no build, no test and no check, and change no file.

## Checklist

1. **Scan.** Run the copy scan on every source root, with the places as its modules.
   Check: the count of hits.
2. **Judge each hit.** Read both sides. A real copy names its one home by the placement order. Any other hit names the reason it stays.
   Check: every hit has one row in your rows file, as `side | side | home or reason | evidence`.

## Done

Done when every hit has a row.

## Answer

One line with the hits, the real copies and your rows file's path. Then each home with the copies it receives.
