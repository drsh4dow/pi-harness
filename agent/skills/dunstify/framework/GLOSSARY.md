# Glossary

Canonical terms for the Dunst framework. Every document, kit, and gate message uses one name per concept from this file.

## Framework layers

- **Principle.** A durable engineering rationale explaining why a family of Dunst rules exists.
- **Portable invariant.** A language-independent structural guarantee that every conforming Dunst implementation enforces.
- **Current testable policy.** A concrete numeric limit, ban list, or strict rule chosen in Dunst today and open to revision based on paired experimental evidence.
- **Implementation.** The concrete tools, configurations, and scripts that enforce Dunst in a specific language or stack.
- **Adoption.** Operational practices used to start a Dunst repository or migrate a legacy repository onto Dunst without runtime coupling to any specific agent orchestrator.

## Architectural nouns

- **Runtime directory.** A top-level source directory named for where its code executes, such as `electron-main/` and `electron-renderer/`, or `src/` in a single-runtime repository. A runtime directory never imports another runtime directory, not even types.
- **Contract.** The `shared/` directory holding types and schemas shared across runtime directories. It holds no runtime logic and imports only `shared/`. Single-runtime repositories have no `shared/` contract.
- **Entry file.** The top-level startup file of a runtime directory, such as `src/index.ts`, `src/app/__main__.py`, or `src/main.rs`. It wires the registry and clients and imports edge files like other code.
- **Feature.** One owned folder of product work at `features/<name>/`. It imports its own files, the edge files of other features, `client/`, `primitives/`, and `shared/`.
- **Reserved file.** A conventional filename inside a feature folder, such as `route.ts`, `_command.py`, or `mod.rs`, discovered statically or by a registry generator so new product work edits no shared root by hand.
- **Registry.** A generated file enumerating features from their reserved files, such as `src/registry.ts`, `src/app/registry.py`, or `src/features/mod.rs`. Generated edits are allowed. Handwritten edits are forbidden.
- **Client.** An owned folder at `client/<name>/` that is the single writer of a durable value or the adapter to an external system, exposed behind named functions. It imports its own files, edge files of other clients, `primitives/`, and `shared/`.
- **Durable value.** Any state that outlives the current process, such as a file on disk, a database row, a stored setting, or a record in an external service.
- **Primitives.** The `primitives/` directory holding stateless code that knows no feature and no external system. It imports only its own files.
- **Edge file.** The sole entry file of a folder that outside code may import at any depth, type-only imports included, such as `index.ts`, `__init__.py`, or `mod.rs`.
- **Inner module.** Any file or subfolder inside a feature, a client, or `primitives/` representing a private part or nested concept. Nested concept folders carry their own edge file.
- **Layout map.** The table in a repository's `CODING_STANDARDS.md` mapping Dunst's nouns to concrete paths, writers, and allowed imports for that repository.

## Module design and structural signals

- **Module.** A unit with an explicit interface and a hidden implementation. In Dunst, a folder and its edge file.
- **Interface.** Everything a caller must know to use a module: exported symbols, types, invariants, error contracts, and ordering guarantees.
- **Implementation.** The internal code behind a module's interface.
- **Depth.** The amount of behavior and complexity concealed behind a small interface.
- **Shallow module.** A module whose interface is nearly as complex as its implementation, such as a pass-through wrapper.
- **Seam.** A boundary where behavior can vary without editing callers in place.
- **Adapter.** A concrete implementation filling a seam, such as a production client or an in-memory test double.
- **Leverage.** The capability callers gain per unit of interface they must learn.
- **Locality.** Keeping code, bugs, and domain knowledge that change together in one owned folder.
- **Placement order.** The three-step decision order for placing code: `primitives/` first, then `client/`, then a dedicated inner module, with remaining product logic staying in its feature.
- **Folder rule.** The split rule triggered when a file exceeds its token cap or a folder exceeds its entry cap: convert the concept into a folder with an edge file and placed parts rather than creating suffixed sibling files such as `store-utils.ts`.
- **Deletion test.** The test for module depth. Imagine deleting the module and inlining it. If its complexity vanishes, merge it into callers. If its complexity reappears across callers, keep it.
- **Single importer.** A shallow-module signal identifying a file imported by only one non-edge file, nominating it to move inside its importer behind that importer's interface.
- **Name-stem sibling.** A shallow-module signal identifying a sibling file named `x-y` beside `x`, nominating a fold back into `x` or a concept folder `x/`.
- **Hub.** A structural signal identifying a file imported by more than one-third of its folder's production files, nominating shared folder vocabulary that should remain reachable rather than form a subgroup.
- **Concept count.** Grouping a source file with its test, fixture, and scenario siblings as one logical concept when dividing a wide folder, while the width gate still counts raw entries.
- **Copy scan.** A duplication check that nominates top-level matching definitions or repeated token blocks across two modules for consolidation into one owner.

## Gates, rules, and exceptions

- **Gate.** An executable check that exits non-zero when a rule is violated and prints a diagnostic identifying the violated rule and its site.
- **Gates command.** The single command that runs every mechanical gate without running the test suite, such as `bun run gates`, `make gates`, or `just gates`.
- **Check command.** The single command run before every commit, executing all local gates cheapest first followed by the test suite, such as `bun run check`, `make check`, or `just check`.
- **Lint ceiling.** Enabling every stable lint group and relevant plugin at error, leaving unfinished groups such as nursery or preview off.
- **Ledger.** The linter configuration file recording every disabled or narrowed lint rule beside a one-line reason, such as `oxlint.config.ts`, `pyproject.toml`, or `[workspace.lints]` in `Cargo.toml`.
- **Collision.** Two lint rules, or a rule and the formatter or compiler, that no valid spelling of a language construct can satisfy at once.
- **Standing choice.** A lint rule kept off permanently in the ledger because another Dunst gate owns the constraint, such as line-count rules superseded by the 5,000-token file-size gate.
- **Ban.** A mechanical rule forbidding a nuanced API (including all alternate spellings) everywhere outside its single designated owner.
- **Ban owner.** The single file or folder in `client/` or `primitives/` permitted to call a banned API and expose a safe named wrapper.
- **Suppression.** Any attempt to bypass a gate without fixing the cause or holding a valid exception, including inline disable directives or disguised spellings such as `Bun.env` for a banned `process.env`.
- **Exception.** A narrow, per-file or per-folder override recorded with a reason, architecture approval, and an `until YYYY-MM-DD` expiry date at most 90 days out.
- **Expiry date.** The `until YYYY-MM-DD` deadline on an exception enforced by `expiry.sh`.
- **Baseline.** A committed count of remaining violations per file and rule during legacy adoption that may only decrease until deleted at zero.
- **Budget script.** A stack-local migration script supporting `record`, `check`, and `finish` to hold a monotonic baseline when tools lack native baseline files.
- **Behavior pin.** A recorded snapshot of externally observable CLI, HTTP, or file outputs (produced by `scripts/pin.ts`) compared byte for byte across refactors.

## Evaluation and experimentation

- **Probe.** A cold agent run given a short product-language prompt naming no files, rules, or exemplars, used to verify whether a repository steers contributors without extra guidance.
- **Policy arm.** One experimental condition in a paired trial differing from the baseline arm by a single testable policy variable, such as `actionable` versus `generic` gate messages.
- **Paired trial.** An experiment executing two or more policy arms on identical starting code, prompt, model, and budget to isolate the effect of one policy variable.
- **Held-out task.** An evaluation task withheld during policy tuning and run only to validate a candidate policy before promotion.
- **Negative task.** An evaluation task where the correct behavior is to refuse an invalid change, reject a forbidden boundary crossing, or avoid adding an unapproved exception.
- **Isolated repo trial.** A trial starting every task from a clean checkout of a fixed baseline commit to eliminate cross-task history drift.
- **Evolving repo trial.** A multi-task trial landing successive tasks onto the same branch per arm to measure compounding pattern copying, drift, and maintenance cost.
- **Clean-room grading.** Copying only permitted editable files from an agent workspace into pristine reference checkouts before executing gate and behavior checks.
- **Tamper finding.** A recorded integrity violation from clean-room grading: `modified`, `deleted`, `added_in_protected_dir`, `unauthorized_file`, or `unreadable`.
- **Smoke test.** A deterministic fixture run verifying that the runner, tamper detection, and grading logic work. A smoke test never justifies promoting a policy.
- **Independently correct unattended task.** The primary empirical metric of Dunst: a task completed with no human intervention within a fixed budget that passes all external behavior checks, regression checks, mechanical gates, and integrity checks.
