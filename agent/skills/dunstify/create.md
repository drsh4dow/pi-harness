# Create

If the prompt omits the language, ask for it and end your turn. This missing input is not the design stop.

## 1. Scout

In `facts.md`, record the language, purpose in the user's words, specified stack choices, target folder (default: current) and a scratch folder outside the repo.

- One [`stack-scout`](roles/stack-scout.md) for all open choices needed for the first feature, including the test runner. Send that list. Skip if empty.
- Without a kit, one [`gate-scout`](roles/gate-scout.md) per gate: Format, Lint ceiling, Types, Boundaries, Bans, Comments, Reserved files and optional Dead code. Send the gate name. For Reserved files and Lint ceiling, also send the framework, waiting for the stack scout's pick if needed.

Rerun each gate scout's tool on its breaking files yourself. Read the messages and check compatibility with the stack picks.

**Done when** every open choice has a versioned pick and every stack-dependent gate rejects its breaking files or has a named gap for the stop.

## 2. The stop

Draft `design.md` in the state folder from the purpose, scout reports and the language reference's `Source root and edge file`. With a kit, include its `Kit` guidance and ledger. Recommend a pick for each decision:

1. **Stack.** Prompt choices, scout picks with versions, reasons and runners-up, CI host or none.
2. **Layout map.** One row per noun used from `$DUNST/GLOSSARY.md` or the repo itself: `Noun | Place | Holds | Writes | May import | Reserved file`. List durable writes or none. For new product work, name the filename the stack discovers or the registry that stays and why.
3. **First feature.** Pick the smallest feature serving the purpose that touches every repeated noun. Name it, describe it in one sentence and place each part as its noun's **exemplar**.
4. **Bans.** Each nuanced API the feature calls, its owner and the function the ban message names.
5. **Rules off.** For each scout or kit proposal, say what it flags and whether fixing it adds lines. Mark proven collisions settled.
6. **Gaps.** Each gate without a tool and the script or rule you'll build instead.

For web UI, add the properties from `$DUNST/adoption/ui.md`. Match each of the five rules in `$DUNST/SPECIFICATION.md` to a map row or gate. List unmatched rules as gaps.

Send the design in one message so a single yes approves every pick. End your turn. Nothing runs through this stop.

**Done when** the user approves every item, `design.md` reflects that approval and `facts.md` includes its path and the approved stack.

## 3. Base

Initialize the default branch with one empty commit. Cut the run branch from it. Start each builder from the run tip and fold its branch back there.

Run one [`base-builder`](roles/base-builder.md) alone. Send the repo path, run branch and each gate scout's tool, version, config path and command.

Clone the returned base commit into a fresh folder, install and run the returned check. From the builder's timing, compute cores per check as CPU time divided by wall time, rounded up. Set **builder slots** to machine core count divided by cores per check. Record slots, base commit, `CODING_STANDARDS.md` path and check command in `facts.md`. Use that same command as the builder check.

**Done when** the fresh clone's check exits 0 and `facts.md` holds the builder slots.

## 4. Gates and exemplars

Start gates and independent parts together:

- Without a kit, one [`gate-builder`](roles/gate-builder.md) per config file holding stack-dependent gates. Send the file and all its gates. If approved, add a UI properties builder even with a kit. Send the gate name and the specification file from `$DUNST/adoption/ui.md` as its config.
- One [`exemplar-builder`](roles/exemplar-builder.md) per first-feature part. Send its name and the paths of parts it calls. A part that calls others waits for them and all gates to fold.
- After all gates and parts fold, one [`doc-builder`](roles/doc-builder.md) for `AGENTS.md` and `CODING_STANDARDS.md` only. Send the `gate` pass and each gate builder's tool message and fix, or none with a kit.

Fold each passing branch as it returns and run the check on each new tip. Read every exemplar in full. Send anything unfit to copy to a fresh exemplar builder for that part. For failed checks or changes needed outside assigned files, send the output to a fresh builder of the same role.

**Done when** each required gate rejects its fixture in the check's test run, each optional gate rejects its fixture where it runs, every part has an interface test, both docs are complete and the check exits 0 on the run tip.

## 5. Probe and hand back

Follow [`references/probes.md`](references/probes.md). Assign each fault to a fresh step 4 builder. Run the check on a fresh clone of the final tip.

Report the layout map as built, each gate and message, exemplar paths, rules off and reasons, each probe prompt and result, and the run branch.

**Done when** every prompt's latest probe passes all five points on the run tip, the check exits 0 on a fresh clone of that tip and you've reported the results.
