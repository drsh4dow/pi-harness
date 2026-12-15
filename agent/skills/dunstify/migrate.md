# Migrate

Finish with less code, fewer and faster tests, every required gate on without a baseline, every module on the layout map and both `AGENTS.md` and `CODING_STANDARDS.md` rewritten.

## 1. Survey

Measure the untouched repo once. No other builds or tests this step.

```sh
bun "$DUNST/scripts/measure.ts" <repo> --root <source root>... --run '<build>' --run '<test>'
```

Include every test folder as a root, add `--ceiling <kit>` for the TypeScript kit and enable the test runner's timing report if available. Save the before JSON in the state folder: module and test lines, comment share, import edges and cycles, size and width violations, command exit codes and seconds, and TypeScript ceiling counts per rule. Stop if build or tests fail. Green CI on the same commit counts as a pass.

A **module** is a top-level folder under a source root or one build package. Treat modules in one import cycle as one. For this survey only, split modules over about 20,000 lines by subfolder.

Record in `facts.md`: repo path, language, source and test roots, JSON and timing report paths, manifest stack and framework, scratch folder outside the repo and each module path. Omit build and test commands.

Start all readers in one turn:

- Per module, send its path to one [`module-reader`](roles/module-reader.md), one [`comment-classifier`](roles/comment-classifier.md) and, if it has tests, one [`test-scorer`](roles/test-scorer.md). Give the latter two their state files `cuts/<module>/comments.tsv` and `cuts/<module>/tests.tsv` respectively. Read their totals, leaving rows for step 4.
- One [`gate-scout`](roles/gate-scout.md) per uncovered stack-dependent gate, including Dead code if uncovered. Send the gate name and, for Reserved files and Lint ceiling, the framework. For a non-TypeScript kit, also send a Lint ceiling scout the kit path to count each ceiling rule on a repo copy. Scouts run only their gate tool.

Verify every finding behind the map by your own search. Don't wait for classifiers or scorers. They keep running through the stop.

**Done when** the JSON is saved, build and tests pass, each module reader has cited paths, each gate scout has a proven tool with counts per rule or a named gap, and each durable value's writer is known.

## 2. The stop

Draft `design.md` in the state folder from module reports, JSON, gate counts, classifier and scorer totals so far and the language reference's `Source root and edge file`. With a kit, use its `Kit` guidance and ledger too. Recommend a pick for each decision:

1. **Layout map.** One row per noun used from `$DUNST/GLOSSARY.md` or the repo itself: `Noun | Place | Holds | Writes | May import | Reserved file | Modules of today`. Map every current module, splitting mixed modules by part. Mark each cycle break. Name the filename replacing each registry or why the registry stays.
2. **Exemplars.** For each repeated noun, choose the cleanest instance readers found as the file to copy. The **pilot** moves first: exemplar places, primitives, the contract, each client and the places they import.
3. **Bans.** Each raw API readers found and each twice-fixed mistake a ban would prevent, with owner and function the message names.
4. **Rules off.** For each scout or kit proposal, give the count, what it flags here and whether fixing it adds lines. Never baseline a rule whose two counts differ. Propose turning it off, citing both counts.
5. **Kept values.** For each fix that changes what the program stores, sends or prints, name the rule, value and single file to exempt. Approval covers exceptions, never changed values.
6. **Size exceptions.** Each oversized file or over-wide folder to keep whole, with reason and expiry at most 90 days out.
7. **Cuts.** Estimate lines removed: non-exempt comments, Dead code findings, Tautology, Mock echo, Text and Wiring tests, Inner tests once interface tests pin their values, modules excluded from the build and `.md` files the Markdown gate rejects. Compare current and projected source and test lines.
8. **Time budget.** Current and target check seconds and each slow test or step moving to CI.
9. **Gaps.** Each gate without a tool and the script or rule you'll build instead.
10.   **Landing.** Choose one final PR or one per step based on trunk activity. Name every open PR that conflicts with a move.

For web UI, include the legacy proposals from `$DUNST/adoption/ui.md`. Match each of the five rules in `$DUNST/SPECIFICATION.md` to a map row or gate. List unmatched rules as gaps.

Send the design in one message so a single yes approves every pick. End your turn.

**Done when** the user approves every item, `design.md` reflects that approval and `facts.md` includes its path.

## 3. Gates and baseline

Cut the run branch from trunk. Start builder branches and worktrees from its latest tip and fold them back there. For an approved per-step landing, **only with publication authorization**, open a PR after each step starting here, stacked on the previous PR.

Move no files. Run one [`baseline-builder`](roles/baseline-builder.md) alone. Send the run branch and worktree, build and test commands, and each gate scout's tool, version, config path, command and counts file.

Fold its commits and run the full check on the run tip. Update `facts.md`:

- Base commit, `CODING_STANDARDS.md` path and commands: build, full check, gates (no tests), record (regenerate baselines from tools, lowering counts only) and finish (remove the baseline only at zero).
- **Builder slots:** divide the machine core count by cores per gates run (reported CPU time divided by wall time, rounded up).
- **Builder check:** gates, then the module's own test command. Gates alone if there's no module or module-specific command.
- **Builder rules:** commit work in progress on your own branch, since worktrees share one stash list; run tests with an empty config home and no paid service, and report a run that touched a real one; verify with the builder check only, and leave the full check to the root.

If approved, start one [`gate-builder`](roles/gate-builder.md) for UI properties after the baseline folds. Send the gate name and the specification file from `$DUNST/adoption/ui.md` as its config.

**Done when** the full check exits 0 on the run tip with the baseline in place and `facts.md` holds the builder check and slots.

## 4. Cut

Wait for all classifiers and scorers. Keep `modules.tsv` current in the state folder: module, cut branch, folded status, source and test lines before and after.

Start one [`cutter`](roles/cutter.md) per module as slots allow. Send:

- Module path, test command, durable values and outside systems from its reader.
- `cuts/<module>/comments.tsv`, `cuts/<module>/tests.tsv` and that module's Dead code rows.

Require a passing builder check and equal pins on each branch head, before and after counts and `cuts/<module>/carry.tsv` for work outside the module. Fold as branches return. Regenerate the baseline with the record command instead of merging it. Verify no count rose. Read the diff for each module whose lines didn't fall.

**Done when** every cut has folded, `modules.tsv` has both sets of counts and you've run the full check (exit 0) and compared every pin (equal) on the combined tip.

## 5. Exemplars

A **place** is one layout destination. Track each in the state folder's `places.tsv`: contributing modules, move branch, folded status and source lines before and after.

Start one [`mover`](roles/mover.md) per pilot place as soon as all its imports have folded. Send:

- Place, map row, assigned parts and their current paths.
- `moves/<place>.sh` in the state folder as its move script path.
- Test command for each contributing module.
- Noun it exemplifies or none, and existing exemplar paths.

**Fold each place as it returns.** Require the move script's result alone in the first commit, later commits confined to the place, zero baseline counts there and equal pins. On the run branch, rerun the script and apply only the later commits. Regenerate baseline and registries, commit the place once and run the gates.

Read each exemplar in full. Send anything unfit to copy to a fresh mover for that place. Before step 6, correct any map row the pilot disproves in `CODING_STANDARDS.md` and `design.md`. Record the change under `## Waiting on you`.

**Done when** every pilot place has folded at zero, you've accepted each exemplar, run the full check (exit 0) and compared every pin (equal) on the combined tip.

## 6. Move

Start one mover per remaining place as its imports fold. Use step 5's inputs, checks and fold procedure. Send the exemplar path for every noun the place holds.

- Missing exemplar: send the noun to a fresh mover in its intended place. Read the result before restarting the blocked place.
- No fix preserves a value: disable the rule for that file alone. Record the date and kept value in the ledger. Add it under `## Waiting on you` unless approved at the stop.

After all folds, replace step 1's source and test roots in `facts.md` with the new layout's roots. Run the full check and compare every pin.

**Done when** every place has folded, every old module is accounted for in a place, every baseline count is zero, the full check exits 0 and every pin compares equal on the tip.

Continue with [Close, probe and hand back](finish.md).
