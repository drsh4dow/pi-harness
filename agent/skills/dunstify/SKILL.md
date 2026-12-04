---
name: dunstify
description: Move a new or existing repo to Dune's layout and hold it there with gates, so its layout and checks constrain what an agent can write.
disable-model-invocation: true
for: [root]
---

# Dunstify

Read the **codebase-design** skill for every noun and rule, and [`references/gates.md`](references/gates.md) for every mechanic. Read the stack's language reference: [`typescript.md`](references/typescript.md), with [`effect.md`](references/effect.md) when `effect` is a dependency, [`rust.md`](references/rust.md), [`python.md`](references/python.md) or [`other.md`](references/other.md). Add [`ui.md`](references/ui.md) for a web or terminal UI, and [`large-repo.md`](references/large-repo.md) when step 1 measures past about 20,000 lines of source.

A new repo stops twice, at step 1 for the stack and at step 2. An existing repo stops once, at step 2. A stop is for a design decision. Publishing still waits for the user's word. Keep the run's notes in the work's state folder, and its waiting items under `## Waiting on you` in the work's `STATE.md`.

## 1. Read and measure

For a new repo, ask the user for the language, the app kind and any framework already chosen, and pick none yourself. Then gather the questions of each reference their answer calls for.

For an existing repo, measure before you read code, with `bun <this skill>/scripts/measure.ts <repo> --root src --ceiling <this skill>/templates/typescript --run '<CI build>' --run '<CI test>'`. Pass each test folder with `--root` too, so test lines count. It prints lines per module, production import edges, import cycles, 90-day commits, files over 600 lines, folders over 20 entries, each command's exit code and seconds, the copy load, and each rule's count from two runs of a scratch copy of the ceiling outside the repo. The **copy load** is what each later agent reads and copies, under `copyLoad` in the JSON: test lines per source line, the share of source lines that are comments and docstrings, and the merged PRs and reverts of the last 30 days. Outside TypeScript, leave out `--ceiling` and count the rules as the language reference says. A rule in `unstableRules` goes to the user with both counts and is never baselined. Keep the JSON in the state folder, then write one list with a number or a path for each item the script cannot know:

- each rule already off in the repo's config, with its count from the JSON;
- where agent session logs exist, the copy load they show: the lines each agent read before its first edit, and the wall time per PR;
- the writer of each durable value, the caller of each outside system, each registry a new feature must edit, each API that takes nuance and that the code calls today, and each mistake the history shows fixed twice;
- each question a language reference asks, such as a schema library or a dependency advisory;
- where two runtimes share a contract, proof that each runtime's build imports it;
- where a move would rewrite most imports, the open PRs it would conflict with.

When the untouched build or tests fail or cannot run here, end the run and tell the user, since no move can be checked against a red tree. A green CI run of the same commit counts as a pass. Confirm each finding a read delegate reports with your own search before the map rests on it.

Done when every item has its number or path and the untouched build and tests pass, or, for a new repo, when the user has answered and every reference's questions are gathered.

## 2. Draw the layout map and stop once

Draw the layout map with one row per noun of codebase-design and per noun of the repo's own:

| Noun | Place | Job | Writer | Imports |
| ---- | ----- | --- | ------ | ------- |

The Writer column names the durable values the row writes, or none. Every existing folder falls under a row, and every folder inside a feature, a client or `primitives/`, at any depth, is a module with one edge file. A file that mixes two rows is split in step 5. Under the map, list:

- the bans, each with its owner and its message. Propose a ban only for an API the code calls today or the first feature will call, and seed an existing repo's bans from the mistakes fixed twice. A mistake that is a missing call is a gap;
- each registry, with the reserved file that replaces it. A registry stays, named here, when the compiler rejects a missing entry, such as a record keyed by a union, or when the stack has no discovery;
- the five rules, each with the row or gate that holds it, and a rule with none named as a gap;
- the rules off, built from the installed tool's own rule list, the rules already off included, each with its step 1 count, what it flags here, whether its fix adds lines and your pick. End with the total for the rules that stay on and the path of a per-rule count table in the state folder;
- the kept values, each rule whose fix would change a value the program stores, sends or prints, such as an order, a status or a stored field, with the one-file exception that keeps the value. Approving this list approves those exceptions, never a changed value;
- each language reference's questions, each file cap exception you ask for, and the open PRs a move would conflict with;
- the **exemplar** of each noun the repo repeats, such as a workflow, a route, a table, a client or a test, which is the one file later work copies. In an existing repo they sit in the pilot, which is the pilot slice of `large-repo.md` or, under about 20,000 lines, the modules you name here for step 5 to move first. A new repo's exemplar of a feature is the feature step 3 writes.

Send it all in one message, each item with your pick. Once the user approves every list, write the map and the lists into the repo's `CODING_STANDARDS.md`.

No later step stops for a design decision. For a later question that no collision proof settles, pick the answer that keeps every rule on, carry it out, and record the question and your pick under `## Waiting on you`. Add no suppression, raise no cap and grant no new exception.

Done when the user has approved the map and every list under it, and `CODING_STANDARDS.md` holds them.

## 3. Raise the ceiling and build the gates

Raise the ceiling and build every gate as `gates.md` and the language reference say. For TypeScript, copy the kit with `bun <this skill>/scripts/kit.ts typescript <repo>` and replace each `<fill-…>` placeholder with the map's value as [`typescript.md`](references/typescript.md#kit) says. Its collisions are proven at its pinned versions. Prove each other collision with files outside the repo before any auto-fix runs, since a fix settles a collision by deleting code. Settle a collision found later the same way, and log it. In an existing repo, the ceiling, the gates, the baseline and the check all land before any file moves.

For a new repo, create the tree from the map and write the exemplar of a feature, one small feature that calls `client/`, and that crosses a contract edge when there are two runtimes.

Done when every gate in `gates.md` exists, a real run of each fails on its fixture with its message in the output, and a new repo's exemplar feature passes every gate.

## 4. Record the baseline and wire the check

Record the baseline and the one check command as `gates.md` says. The check runs every gate there, registry drift, expiry and markdown included. For TypeScript, `bun tools/budget.ts record` writes every baseline file and switches the kit's `check` to its baseline form.

Done when the work is committed, and the check exits 0 on a clean checkout after its install step and fails after one added violation of a baselined rule, or of any rule in a new repo.

## 5. Burn the baseline down

A new repo goes on to step 6. Up to about 20,000 lines of source, run under the autonomous-run playbook, with this step's done line as the exit. Past that, run under the **figure-it-out** skill with the slices of `large-repo.md`. There an integration owner makes the edits reserved for you, and you still read each diff and audit its receipts.

Give each module one owner, a delegate in its own worktree on its own branch. The owners of `primitives/`, `client/` and the modules that hold the exemplars run first, since features' parts move into the first two and every other module copies the exemplars. Modules with no import between them run in parallel, and you settle a shared importer's lines, such as the entry file's, when you rebase the later branch. Each owner's brief says:

- Edit your module's files, and lower its baseline counts with the record command, `bun tools/budget.ts record` for TypeScript. Outside it, change only the lines that name a moved file or a renamed export, in importers, the build's module list, baseline files and CI coverage lists, with one scripted rewrite. Report any other change you need, and the root makes it. The ledger, gate rules, check command, `CODING_STANDARDS.md`, ADRs and glossary are the root's.
- Fix each violation with no suppression, and place each part by the placement order and the folder rule of codebase-design.
- Copy the exemplar of each noun. When your module needs a shape no exemplar shows, report it, and the root adds the exemplar first.
- Keep every value the program stores, sends or prints, proven by comparing the outputs before and after, byte for byte except generated ids and clock times. For TypeScript, record a pin with `bun tools/pin.ts record` before the move and `compare` after, and write no pin by hand. When no value-keeping fix satisfies a rule, report the file, the rule and the kept value. The root turns the rule off for that one file with a dated ledger line that names the kept value, and adds a line under `## Waiting on you` unless the stop approved that kept value.
- Start in one turn every leaf that waits on no other leaf's result, and record the pin before any leaf edits your module's source.
- Remove comments through the **no-comments** skill, so what each says reaches its destination first. Accept a directive it keeps open with its issue, and fix the violation under each directive it removes. Keep or move a comment that a file the comment check skips holds as the only record of what the file does.
- File each excuse issue in the repo's tracker, and fix and close it in the module where the fix lands. An issue is never the home of a baseline entry.
- Before the move, write your module's **interface tests**. Each asserts through an edge file and pins a value the program stores, sends or prints. Then run the language reference's mutation tool on your module, and record its **mutation score**, the share of its mutants the tests kill. Delete each test that kills no mutant the others miss, and each test that asserts the code's text, its wiring or a mock's echo once an interface test pins that value. A test kills a mutant the others miss when deleting it lets that mutant survive, so restore each deletion that lowers the score. Keep every assertion of an interface test. Where the language reference names no mutation tool, delete only the text, wiring and mock-echo tests that an interface test covers.
- Commit work in progress on your own branch, since worktrees share one `git stash` list.
- Run tests, evals and break runs with an empty config home, such as `XDG_CONFIG_HOME`, and no paid service. Report any run that touched a real service.
- Rerun a test that fails with a timeout or `EADDRINUSE` once alone before you call it failed, and keep both logs.
- Each commit passes the check on its own. Done when your module's counts are zero, except each directive the no-comments skill keeps open with its issue, its source lines fell, its test lines fell unless it had none, its mutation score held, and the check passes on your branch.

Read each owner's diff, and accept its check when its answer quotes the receipt line verbatim naming the branch head's tree. Otherwise a leaf runs it. In a rebase, regenerate baseline files from the tool, such as with `record`, which refuses a raised count, send a real source conflict back to its owner, and confirm that every budget only fell. Run each pin's `compare`, or the runtime scenarios outside TypeScript, on the merged tip, and prove that each commit passes the check.

Once every module has moved, run the copy scan of [`COPY-SCAN.md`](../codebase-design/COPY-SCAN.md) on the whole source root, with the map's modules.

Done when every baseline count is zero, `size-limits.txt` holds no baseline line, every registry the map planned to replace is replaced, each real copy has one home, each excuse issue is fixed and closed, and each module's source lines fell, its test lines fell unless it had none, and its mutation score held.

## 6. Hand back

When another skill has the run reviewed before you hand back, start that review once the check passes on the moved code, and do this step while it runs. Delete the baseline files, the budget script, the pins and `tools/pin.ts`, so the check runs each tool raw. For TypeScript, `bun tools/budget.ts finish` does all of it and restores the raw `check` once every count is zero. `AGENTS.md` holds the check command and when to read `CODING_STANDARDS.md`. `CODING_STANDARDS.md` holds the layout map, each noun's exemplar, the folder rule, the placement order, a table pairing each rule with its gate, and the rules that need judgment. Fold an existing `AGENTS.md` into the two. Delete each line a gate or config now states or that contradicts the ledger, and give each checkable prose rule a gate.

Rerun `measure.ts` on the tip with step 1's arguments. Add under `## Waiting on you` a rerun 30 days after the branch lands, comparing its merged PRs and reverts with step 1's.

Report bugs outside the run's scope with evidence, and file them as issues once the user approves. A branch of more than 100 commits cannot land through GitHub's rebase merge, so name the landing path and wait for the user before a fast-forward push.

Done when the check exits 0 on a clean checkout with no baseline file, and your reply holds the map as built, the ledger with reasons, each rule's step 1 count and each gate's step 4 count beside its count now, the copy load of step 1 beside the copy load on the tip, every change a user or another system can see, each real copy with its home, the registries that stay, and what waits under `## Waiting on you`. The reply carries fixes, never a cleanup plan.
