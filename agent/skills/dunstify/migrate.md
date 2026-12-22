# Migrate

Finish with less code, fewer and faster tests, all required gates on without baselines, every module mapped and both `AGENTS.md` and `CODING_STANDARDS.md` rewritten.

## 1. Survey

Before measurement, dispatch or resume, read [Survey and progress](survey.md).

A **module** is one build package or top-level folder under a source root. Combine modules in an import cycle. For survey only, split modules over about 20,000 lines by subfolder.

Record in `facts.md`: repo path, language, source and test roots, JSON and timing report paths, manifest stack and framework, scratch folder outside the repo, module paths, manifests and independently checkable projects. Survey modules need not be projects. Omit build and test commands.

Queue only work missing from the saved inventory and accepted reports:

- Per module send its path to one [`module-reader`](roles/module-reader.md), one [`comment-classifier`](roles/comment-classifier.md) and, if tested, one [`test-scorer`](roles/test-scorer.md). Give the latter two `cuts/<module>/comments.tsv` and `cuts/<module>/tests.tsv` respectively in the state folder. Read totals only; save rows for step 4.
- One [`gate-scout`](roles/gate-scout.md) per uncovered stack-dependent gate, including Dead code. Send gate name and, for Reserved files and Lint ceiling, framework. For non-TypeScript kits also send a Lint ceiling scout the kit path to count each ceiling rule on a repo copy. Scouts run only their gate tool.

Require cited module paths, each durable value's writer and a proven tool with per-rule counts or named gap per gate. Verify every map finding by your own search. Track classifiers and scorers through design review. Drain their wave before starting heavy jobs.

## 2. Get design approval

Draft `design.md` in the state folder from module reports, JSON, gate counts, classifier and scorer totals so far, the language guide's `Source root and edge file` and any `Kit` guidance and ledger. Recommend:

1. **Layout:** one row per noun used from `$DUNST/GLOSSARY.md` or the repo: `Noun | Place | Holds | Writes | May import | Reserved file | Modules of today`. Map every module, splitting mixed ones by part. Mark cycle breaks. Name the filename replacing each registry or justify keeping it.
2. **Exemplars:** cleanest instance readers found per repeated noun. Move the **pilot** first: exemplar places, primitives, contract, clients and places they import.
3. **Bans:** each raw API found and twice-fixed mistake preventable by a ban, with owner and function named in the diagnostic.
4. **Rules off:** count, actual findings and whether fixing adds lines for each scout or kit proposal. Never baseline a rule whose two counts differ; propose disabling it and cite both counts.
5. **Kept values:** for fixes changing what the program stores, sends or prints, name rule, value and single file to exempt. Approval covers exceptions, never changed values.
6. **Size exceptions:** reason and expiry within 90 days for each oversized file or over-wide folder kept whole.
7. **Cuts:** compare current and projected source and test lines. Estimate lines removed from non-exempt comments, Dead code, Tautology, Mock echo, Text and Wiring tests, Inner tests once interface tests pin their values, modules excluded from the build and rejected `.md` files.
8. **Time budget:** current and target check seconds, slow tests or steps moving to CI.
9. **Gaps:** script or rule to build for each gate lacking a tool.
10.   **Workspace:** map projects, roots, dependencies and existing native checks to Turbo tasks. Pin the latest compatible tools. Require explicit approval and equivalent coverage for native-only.
11.   **Landing:** one final PR or one per step based on trunk activity. Name every open PR conflicting with moves.

For web UI include legacy proposals from `$DUNST/adoption/ui.md`. Map each of the five rules in `$DUNST/SPECIFICATION.md` to a row or gate; list misses as gaps.

Present the whole design and wait for user approval of every item. Update `design.md` and record its path in `facts.md`.

## 3. Gates and baseline

Cut the run branch from trunk. Start builders from its latest tip and fold back there. For approved per-step landing, **only with publication authorization**, open a PR after each step starting here, stacked on the previous PR.

Move no files. Run one [`baseline-builder`](roles/baseline-builder.md) alone. Send run branch and worktree, build and test commands and each gate scout's tool, version, config path, command and counts file.

Fold its commits and prove workspace coverage with the baseline. Run the independent workspace verifier, then compare selected projects and tasks against the approved map. Require the full check to exit 0. Update `facts.md`:

- Base commit, `CODING_STANDARDS.md` path and commands: build, full check, gates (no tests), record (regenerate baselines from tools, lowering counts only), finish (remove baseline only at zero).
- **Builder slots:** refresh capacity with the measured peak parallelism of each builder's tools.
- **Builder check:** use `dev` during edits. Before handoff run gates, then the module's test command. Gates alone if no module or module-specific command.
- **Builder rules:** commit work in progress on your branch (worktrees share stashes). Test with empty config home and no paid service; report any run touching a real service. Verify with the builder check only, never the full check.

After the baseline folds, queue one [`gate-builder`](roles/gate-builder.md) for approved UI properties. Send gate name and specification file from `$DUNST/adoption/ui.md` as config.

## 4. Cut

Wait for all classifiers and scorers. Track each module in the state folder's `modules.tsv`: cut branch, folded status, source and test lines before and after.

Queue one [`cutter`](roles/cutter.md) per module its path, reader's test command, durable values and outside systems, `cuts/<module>/comments.tsv`, `cuts/<module>/tests.tsv` and Dead code rows.

Fold branches as they return. First require a passing builder check and equal pins on the branch head, before and after counts and `cuts/<module>/carry.tsv` for work outside the module. Regenerate the baseline with record instead of merging it; verify no count rose. Review diffs where lines didn't fall.

After all cuts fold, verify `modules.tsv` is complete. Require full check exit 0 and equal pins on the combined tip.

For steps 5 and 6, read [Move the approved layout](move.md).
