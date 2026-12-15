# Glossary

Use these terms in docs, kits and gate messages. See the [specification](SPECIFICATION.md) and [kit mapping](SPECIFICATION.md#shipped-kit-mapping).

## Framework layers

- **Principle.** Why a family of rules exists.
- **Portable invariant.** Guarantee every implementation enforces.
- **Current testable policy.** Default revisable by architecture decision or paired trial.
- **Implementation binding.** Stack-specific tools, configs and scripts enforcing the rules.
- **Adoption.** Setup or migration without a runtime dependency on an agent orchestrator.

## Architectural nouns

- **Layout map.** Paths, writers and [allowed imports](SPECIFICATION.md#layout-map-and-allowed-imports) in `CODING_STANDARDS.md`.
- **Runtime directory.** Top-level source folder for one execution target (`electron-main/`, `electron-renderer/`; `src/` for a single target). No cross-runtime imports, even for types.
- **Contract.** `shared/`: types, schemas and [API declarations](SPECIFICATION.md#layout-map-and-allowed-imports) shared across runtimes. Imports no runtime. Absent with one runtime.
- **Entry file.** Runtime startup code wiring registry and clients.
- **Feature.** Unit of product work in `features/<name>/`.
- **Reserved file.** Discovery point identified by filename (`route.ts`, `_command.py`, `mod.rs`).
- **Registry.** Feature list generated from reserved files, never hand-edited.
- **Client.** Sole writer or external adapter exposing named functions from `client/<name>/`.
- **Durable value.** State surviving the process: file, row, setting or external record.
- **Primitives.** Stateless code in `primitives/`, independent of features and external systems. Imports only its own files.
- **Edge file.** A folder's only import target for outside callers, at any depth, even for types (`index.ts`, `__init__.py`, `mod.rs`).
- **Inner module.** Private file or nested concept inside a feature, client or `primitives/`. Nested concepts have edges too.

## Module design and structural signals

- **Module.** Folder hiding implementation behind an edge file.
- **Interface.** What callers must know: symbols, types, invariants, error contracts and ordering guarantees.
- **Implementation.** Code behind the interface.
- **Depth.** Complexity hidden by a small interface.
- **Shallow module.** Interface nearly as complex as its implementation, as in a forwarding wrapper.
- **Adapter.** Implementation replaceable without caller changes, e.g. a production client or test double.
- **Locality.** Code, tests and rules that change together share one owned folder.
- **Exemplar.** Working example to copy, e.g. a feature and its interface test.
- **Placement order.** First match: primitive, client, dedicated module. Other product logic stays in its feature.
- **Folder rule.** Split by concept into folders with edges, not suffixed siblings like `store-utils.ts`.
- **Deletion test.** Inline mentally. Merge if complexity disappears; keep if it spreads across callers.

[Structural signals](SPECIFICATION.md#deep-modules-locality-and-the-deletion-test) guide inspection:

- **Single importer.** Only one non-edge file imports the file.
- **Name-stem sibling.** `x-y` beside `x`.
- **Hub.** File imported by more than one-third of its folder's production files.
- **Concept count.** A file and its tests, fixtures and scenarios count as one concept. Width counts raw entries.
- **Copy scan.** Cross-module search for duplicate top-level definitions or repeated token blocks.

## Gates, rules, and exceptions

- **Gate.** Executable check. Failure names the rule and site and exits non-zero.
- **Gates command.** All local mechanical checks, cheapest first, without tests.
- **Check command.** Gates then tests. Run before every commit.
- **Lint ceiling.** All stable groups and relevant plugins at error; nursery and preview off.
- **Ledger.** Linter config with a one-line reason per disabled or narrowed rule.
- **Collision.** No spelling satisfies two rules or a rule and the compiler or formatter.
- **Standing choice.** Permanent lint exclusion because another gate owns the constraint, e.g. token caps replace line counts.
- **Nuanced API.** Easily misused operation, e.g. writing without coordinating readers.
- **Ban.** Mechanical rejection of every spelling of a nuanced API outside its owner.
- **Ban owner.** Sole file or folder in `client/` or `primitives/` allowed to use the API and expose its safe wrapper.
- **Suppression.** Bypass without a fix or valid exception, e.g. inline disable or `Bun.env` for banned `process.env`.
- **Exception.** Override for one file or folder with reason, architecture approval and expiry.
- **Expiry date.** `until YYYY-MM-DD`, by default at most 90 days ahead. Enforced by `expiry.sh`.
- **Baseline.** Committed migration count per file and rule. Only decreases; delete at zero.
- **Budget script.** Local `record`, `check` and `finish` tool when native baselines are unavailable.
- **Behavior pin.** CLI, HTTP or file snapshot compared byte for byte by `scripts/pin.ts` across refactors.

## Evaluation and experimentation

- **Probe.** Fresh agent given a short product request naming no files, rules or exemplars.
- **Policy arm.** Trial condition, e.g. `actionable` or `generic` gate messages.
- **Paired trial.** Two or more arms varying one policy with identical starting code, prompt, model and budget.
- **Held-out task.** Reserved during tuning for validation before promotion.
- **Negative task.** Success requires rejecting an invalid change or boundary crossing, or avoiding an unapproved exception.
- **Isolated repo trial.** Each task starts from the same clean baseline commit.
- **Evolving repo trial.** Successive tasks land on one branch per arm to measure copying, drift and maintenance cost.
- **Clean-room grading.** Run gates and behavior checks in pristine reference checkouts with only permitted editable files copied from the agent workspace.
- **Tamper finding.** Grading integrity violation: `modified`, `deleted`, `added_in_protected_dir`, `unauthorized_file` or `unreadable`.
- **Smoke test.** Deterministic fixture checking runner, tamper detection and grading. Cannot justify promoting a policy.
- **Independently correct unattended task.** Completed within a fixed budget without human intervention, passing all external behavior, regression, gate and integrity checks. Dunst's primary metric counts these tasks.
