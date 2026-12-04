# Migrate

Move a legacy repo to dunst in one run. The run ends with less code, fewer and faster tests, every gate of [`references/gates.md`](references/gates.md) on with no baseline, each module in its place on the layout map, and `AGENTS.md` and `CODING_STANDARDS.md` rewritten.

## 1. Survey

Measure first, with one run of the build and one run of the tests. Run `bun <this skill>/scripts/measure.ts <repo> --root <source root>... --run '<build>' --run '<test>'`, with each test folder as a root too, `--ceiling <kit>` for the TypeScript kit, and the runner's timing report switched on in the test command where it has one. Keep its JSON in the state folder. It holds the numbers before: lines per module, test lines, the share of comment lines, import edges and cycles, files over the size cap, folders over the width cap, each command's exit code and seconds, and with the TypeScript kit each rule's count under it. This is the only run of the build or the tests in this step.

End the run when the untouched build or tests fail, since no cut can be proven against a red tree. A green CI run of the same commit counts as a pass.

A **module** is a top-level folder of a source root, or one package of the build tool. Modules in one import cycle of the JSON are one module. For this step only, split a module past about 20,000 lines by its subfolders.

Write `facts.md` in the work's state folder. It holds the repo's path, the language, the source and test roots, the paths of the JSON and the timing report, the path of `templates/<language>/` when that kit exists, this skill's folder, the stack the repo's manifest names with its framework, a scratch folder outside the repo, and each module's path. Leave the build and test commands out, since no reader runs them.

**Fan out.** Start every reader in one turn. A reader of this step runs no build, no test and no check. A gate scout runs its own gate's tool and nothing else.

- One `module-reader` ([`roles/module-reader.md`](roles/module-reader.md)) per module.
- One `comment-classifier` ([`roles/comment-classifier.md`](roles/comment-classifier.md)) per module.
- One `test-scorer` ([`roles/test-scorer.md`](roles/test-scorer.md)) per module that has tests.
- One `gate-scout` ([`roles/gate-scout.md`](roles/gate-scout.md)) per stack-dependent gate the kit does not cover, and one for Dead code unless the kit covers it. With a kit other than the TypeScript one, start one for Lint ceiling too, sent the kit's path, to count each rule of the kit's ceiling on a copy of the repo, since `measure.ts` runs only an oxlint ceiling.

| Role                                   | Send                                                                                                    | Why                                                                            |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `module-reader`                        | The module's path                                                                                       | It reads one module whole, so no finding is split between two readers          |
| `comment-classifier` and `test-scorer` | The module's path, and `cuts/<module>/comments.tsv` or `tests.tsv` in the state folder as its rows file | Step 4's cutter works from that file, and you read only its totals             |
| `gate-scout`                           | The gate's name                                                                                         | It proves the gate's tool and counts what the tool finds on a copy of the repo |

**Returns.** Each role's Answer: from a module reader its findings with a path each, from a classifier or scorer one line of totals, and from a gate scout a proven tool with a count per rule.

**Root checks.** Every checklist item carries its evidence. Confirm with your own search each finding the layout map will rest on. Go on to step 2 once every module reader and gate scout has answered. Classifiers and scorers keep running through the stop.

**Done when** the JSON is saved, the build and tests are green, every module reader and gate scout has answered, and the code that issues each durable value's writes is named.

## 2. The stop

Draft the design as `design.md` in the state folder, from the module readers' answers, the JSON, the gate scouts' counts, the totals the classifiers and scorers have returned so far, and the `Source root and edge file` section of the language reference, with its `Kit` section when the kit exists, since that section lists the rules the kit turns off. It holds ten items, each with your pick:

1. **The layout map.** One row per noun of codebase-design this repo uses and per noun of its own, with every module of today under a row.

   | Noun | Place | Holds | Writes | May import | Reserved file | Modules of today |
   | ---- | ----- | ----- | ------ | ---------- | ------------- | ---------------- |

   A module that mixes two rows names the row of each part. A module made of an import cycle names where the cycle breaks. Reserved file names the filename that replaces a registry, or the registry that stays and why.

2. **The exemplars.** For each noun the repo repeats, the cleanest instance a module reader named. It becomes the one file later work copies. The places that hold the exemplars, with primitives, the contract, each client and each place one of them imports, are the **pilot** and move first.
3. **The bans.** Each API a module reader found used raw, and each mistake fixed twice that a ban would stop, with its owner and the function its message names.
4. **The rules off.** Each rule a scout or the kit wants off, with its count, what it flags here, whether its fix adds lines, and your pick. Name each rule whose two counts differ. It is never baselined, so your pick turns it off with both counts as its reason.
5. **The kept values.** Each rule whose fix would change a value the program stores, sends or prints, such as a key order or a status, with the one file where the rule goes off to keep the value. Approving this list approves those exceptions, never a changed value.
6. **The size exceptions.** Each file over the size cap or folder over the width cap that stays whole, such as test data, with its reason and a date at most 90 days out.
7. **The cuts.** What the run deletes, in lines: every comment, each finding of the Dead code scout, each test of the classes Tautology, Mock echo, Text and Wiring, each Inner test once an interface test pins its value, each module the build leaves out, and each `.md` file the Markdown gate would reject. Give the source lines and test lines of today beside your estimate for the end of the run.
8. **The time budget.** The check's seconds today, the seconds you aim for, and each slow test or step that moves to CI to get there.
9. **The gaps.** Each gate with no tool, and the script or rule you will build in its place.
10.   **The landing.** One PR at the end or one per step, picked by how fast trunk moves, with each open PR a move would conflict with.

For a repo with a web UI, add what [`references/ui.md`](references/ui.md) proposes for a legacy repo.

Check the draft against dunst's five rules. Each rule names the map row or the gate that holds it, and a rule that names none is one more gap.

Send the design as one message, worded so one yes approves every pick, and end your turn. Classifiers and scorers keep running through this stop. Start no builder before the user answers.

Once the user answers, change `design.md` to match, and add its path to `facts.md`.

**Done when** the user has approved every item, and `design.md` holds the design as approved.

## 3. Gates and baseline

Cut the run's branch from trunk. Every builder's branch is cut from the run's branch and folds back into it. Where the stop chose one PR per step, open a PR for the run's branch once each step from here on is done, each stacked on the one before.

**Fan out.** One `baseline-builder` ([`roles/baseline-builder.md`](roles/baseline-builder.md)), alone, since every later builder starts from its commits. No file moves in this step.

| Send                                                                  | Why                                                                      |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| The run's branch and its worktree                                     | Its commits there are the base of every later branch                     |
| The build and test commands                                           | It writes the check around them                                          |
| Each gate scout's tool, version, config path, command and counts file | It installs each proven config, and its baseline must match those counts |

**Returns.** Its Answer: the base commit, the check command, the **gates command**, which is the check without the tests, the **record command**, which rewrites every baseline file from the tools and writes only lower counts, the **finish command**, which removes the baseline once every count is zero, and the gates command's wall time and CPU time with the machine's core count.

**Root checks.** Every checklist item carries its evidence. Run the full check on the tip of the run's branch. Set the **builder slots** to the core count divided by the cores one run of the gates command keeps busy, which is its CPU time over its wall time, rounded up. Add the build command, the check command, the gates command, the record command, the finish command, the path of `CODING_STANDARDS.md`, the base commit and the builder slots to `facts.md`. Name the builder check as the gates command followed by the module's own test command, and as the gates command alone for a builder with no module or with no test command of its own. Add these builder rules as written: commit work in progress on your own branch, since worktrees share one stash list; run tests with an empty config home and no paid service, and report a run that touched a real one; verify with the builder check only, and leave the full check to the root.

When the stop approved the UI properties gate, start one `gate-builder` ([`roles/gate-builder.md`](roles/gate-builder.md)) once the baseline builder has folded. Send it its branch and worktree, the specification file of [`references/ui.md`](references/ui.md) as its config file, and the gate's name.

**Done when** the full check exits 0 on the tip of the run's branch with the baseline in place, and `facts.md` holds the builder check and the builder slots.

## 4. Cut

Start once every classifier and scorer has answered. Write `modules.tsv` in the state folder, one row per module with its cut branch, whether it has folded, and its source and test lines before and after. Keep it current, since it is your record of the run across a compaction.

**Fan out.** One `cutter` ([`roles/cutter.md`](roles/cutter.md)) per module, every module at once, up to the builder slots. Cut each one's branch and worktree from the tip of the run's branch.

| Send                                                                                        | Why                                                                              |
| ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| The module's path, its branch and its worktree                                              | It edits only this module's files, so every branch folds with no source conflict |
| The module's test command, from its module reader                                           | It completes the builder check, which is the gates command and then this command |
| `cuts/<module>/comments.tsv` and `tests.tsv`, and the module's rows of the Dead code counts | It cuts from lists already judged, and hunts for nothing                         |
| The module's durable values and outside systems, from its module reader                     | They are the values it pins before its first edit                                |

**Returns.** Its Answer: a branch whose head passes the builder check and every pin, the module's lines before and after, and `cuts/<module>/carry.tsv` for what belongs outside the module.

**Root checks.** Every checklist item carries its evidence. Fold each branch as it returns. Regenerate the baseline with its record command instead of merging it, and confirm every count only fell. Read the diff of each module whose lines did not fall. Once every branch has folded, run the full check and every pin's compare on the tip.

**Done when** every module's cut branch has folded, the full check exits 0 and every pin compares equal on the tip, and `modules.tsv` holds each module's lines before and after.

## 5. Exemplars

A **place** is one destination of the layout map, such as `primitives/`, one client or one feature. Write `places.tsv` in the state folder, one row per place with the modules of today that feed it, its move branch, whether it has folded, and its source lines before and after.

**Fan out.** One `mover` ([`roles/mover.md`](roles/mover.md)) per place of the pilot, which is primitives, the contract, each client, each place that holds an exemplar, and each place one of those imports. Start a place once every place it imports has folded, up to the builder slots. Cut each one's branch and worktree from the tip of the run's branch.

| Send                                                                       | Why                                                                                     |
| -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| The place, its map row, and each part the map gives it with its path today | It gathers those parts and owns that one destination, so no two movers write one folder |
| Its branch and worktree                                                    | Movers commit at once, and a branch each keeps them apart                               |
| `moves/<place>.sh` in the state folder as the path of its move script      | You rerun that script at the fold, so its relocation never needs a merge                |
| The test command of each module of today it draws from                     | They complete its builder check                                                         |
| The noun its place is the exemplar of, or none                             | It shapes that file as the one every later mover copies                                 |

**Returns.** Its Answer: a branch whose first commit is its move script's result and whose other commits touch only its place, with the place's baseline counts at zero and every pin equal.

**Root checks.** Every checklist item carries its evidence. Fold each place as it returns: on the tip of the run's branch, run its move script, apply its other commits, regenerate the baseline and each generated registry, and commit the place as one commit. Run the gates command on the new tip. Read each exemplar whole, since every mover of step 6 copies each line of it, and give what a copy should not carry to a fresh `mover` for that place. When a pilot place shows a row of the layout map wrong, have a leaf correct the row in `CODING_STANDARDS.md` before step 6 starts, change `design.md` to match, and add the change under `## Waiting on you`. Once every pilot place has folded, run the full check and every pin's compare on the tip.

**Done when** every pilot place has folded with its baseline counts at zero, you have read and accepted each exemplar, and the full check exits 0 and every pin compares equal on the tip.

## 6. Move

**Fan out.** One `mover` per remaining place. Start every place whose imports have folded at once, up to the builder slots, and each other place as its imports fold.

Send what step 5 sends, with one change:

| Send                                           | Why                                                            |
| ---------------------------------------------- | -------------------------------------------------------------- |
| The path of the exemplar of each noun it holds | It copies the exemplar's shape for each noun, and invents none |

**Returns.** Its Answer, as in step 5.

**Root checks.** Fold each place as step 5 says. When a mover names a shape no exemplar shows, start a fresh `mover` for the place that should hold that exemplar, sent the noun, read what it writes, then start the first place again. When a mover names a violation that no value-keeping fix ends, have a leaf turn the rule off for that one file in the ledger with a date and the kept value, and add it under `## Waiting on you` unless the stop approved that value. Once every place has folded, write the layout's source and test roots into `facts.md` in place of step 1's, then run the full check and every pin's compare on the tip.

**Done when** every place has folded, no module of today is left outside a place, every baseline count is zero, and the full check exits 0 and every pin compares equal on the tip.

## 7. Close

**Fan out.** Start all three kinds in one turn, since no two write the same file.

- One `copy-scout` ([`roles/copy-scout.md`](roles/copy-scout.md)) for the whole repo. It is a reader.
- One `carry-builder` ([`roles/carry-builder.md`](roles/carry-builder.md)) for every carry file.
- Three `doc-builder`s ([`roles/doc-builder.md`](roles/doc-builder.md)) in a row on one branch, each started once the one before has answered, with the passes `prune`, `disclose` and `gate`. Each is more radical than the last and commits alone.

Then start one `mover` per place the copy scout names as the home of a real copy.

| Role            | Send                                                                                            | Why                                                                                |
| --------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `copy-scout`    | The places of the layout map, and `copies.tsv` in the state folder as its rows file             | A copy is logic in two places, so the places are the scan's modules                |
| `carry-builder` | Its branch and worktree, and the path of every `cuts/<module>/carry.tsv`                        | It writes each ADR, term and issue once, however many modules carried it           |
| `doc-builder`   | Its branch and worktree, its pass, and for `gate` each message a gate scout quoted with its fix | A reviewer can keep the passes they agree with, since each is one commit           |
| `mover`         | What step 5 sends, with the copies its place receives as its parts                              | It points every caller at the one home with its move script, as it moved the place |

**Returns.** Each role's Answer: the real copies with their homes, the ADRs, terms and issues written, three doc commits, and each home's branch.

**Root checks.** Every checklist item carries its evidence. Fold each branch as it returns, and each mover's as step 5 says. Once every branch has folded, run the full check on the tip.

**Done when** each real copy has one home, every carry row names what was written for it, the three doc passes have folded, and the full check exits 0 on the tip.

## 8. Probe and hand back

Probe the repo as [`references/probes.md`](references/probes.md) says. A fresh `mover` fixes a fault in an exemplar, and a fresh `doc-builder` on the `gate` pass a fault in a doc. A fault in a gate goes under `## Waiting on you` with the probe's diff when no builder's fix holds.

Once every probe passes, run every pin's compare on the tip a last time. Then run the finish command and commit its result, so the check runs each tool with no baseline.

Then measure again. Run step 1's measure command on a fresh clone of the tip, with the layout's roots and the check command as its one run. It is the last run of the full check, and its JSON holds the numbers after.

Reply with the numbers before beside the numbers after, which are source lines, test lines, the share of comment lines, the check's seconds against the time budget, and each rule's count. Then the layout map as built, each exemplar's path, each gate with its message, each rule off and each kept value with its reason, each real copy with its home, each registry that stays, each issue filed, each bug a builder met and kept, each probe's prompt with its result, and the landing the stop chose.

Then open the PR the landing calls for.

**Done when** every prompt's latest probe passes all five points, the full check exits 0 on a fresh clone of the tip with no baseline file, the check's seconds are within the time budget or your reply names what still exceeds it, and your reply holds the list above.
