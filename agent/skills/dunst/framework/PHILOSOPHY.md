# Philosophy

Dunst is an agent-first software engineering framework. It shapes a repository around executable architecture rules, bounded context units, and isolated ownership so that automated contributors produce maintainable code without constant human intervention.

This document explains why Dunst makes these trade-offs, how it orders its commitments, how it separates fixed invariants from testable policies, and which prior work it builds on. For exact definitions, read [the glossary](GLOSSARY.md). For normative rules and tool bindings, read [the specification](SPECIFICATION.md).

## Agent-first by design

Most coding guidelines assume a long-lived human maintainer who holds the whole architecture in memory and dislikes rigid tooling. Dunst assumes a different contributor. Derived from Lauren Tan's Dune framework, Dunst models every contributor as an agent arriving with a narrow prompt and a small set of nearby files.

A contributor working under that limited context tends to follow five habits:

- It copies the nearest working pattern it sees.
- It edits the file already open instead of creating a clean module.
- It chooses the shortest path that compiles and passes local checks.
- It leaves dead code in place when callers outside its window are not visible.
- It obeys the local request even when that edit violates a system invariant.

Because the repository itself is one of the agent's largest inputs, every file becomes a template for future edits. A workaround left in the tree teaches the next agent to copy that workaround. Dunst adopts Dune's central aim: make the locally obvious change the globally correct change.

This premise changes the strictness trade-off. Human engineers often resent rules that ban comments in source files, enforce every stable lint rule at error, forbid direct imports of internal files, require generated registries, and cap file and folder sizes. A fast mechanical rejection can give an agent another attempt within budget. A precise diagnostic might make that attempt more successful, but only if the agent sees it. Strictness that irritates a human author can still lower defect rates and review load for automated contributors, though every strict policy must earn its place through measurement rather than faith.

## Ordered commitments

Dunst orders five engineering commitments. When two goals conflict, the higher item wins.

1. **Correctness and safety.** Preserve system invariants, serialize non-atomic writes to durable state, parse untrusted data at program boundaries, and fail loudly on broken assumptions. Never relax a correctness check to save tokens or finish faster.
2. **Simplicity.** Hide implementation detail inside deep modules, keep one obvious writer per durable value, prefer flat explicit control flow, and delete unused code and unnecessary layers. Simplicity is a deliberate revision, not the first working draft.
3. **Changeability.** Isolate product features in dedicated folders, discover features mechanically through reserved files, enforce dependency direction, and assert behavior through module interfaces so internals can change without rewriting callers or tests.
4. **Agent efficiency.** Bound file sizes and folder widths, place clean exemplars near future edits, make the conventional path require fewer decisions than a shortcut, and print exact remediation steps in gate diagnostics.
5. **Fast feedback.** Run every core gate from one command ordered cheapest first so wrong edits fail in seconds. A check too slow for every commit, such as mutation testing or browser property checks, moves to continuous integration instead of weakening the local loop.

## Five layers of the framework

Readers porting Dunst to a new stack need to know which parts are fixed and which parts are changeable. Dunst separates every design choice into five layers.

| Layer                   | Question it answers                                    | Stability            | Example                                                                                                            |
| ----------------------- | ------------------------------------------------------ | -------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Principle               | Why does this constraint exist?                        | Fixed                | Put constraints in code and checks before prose.                                                                   |
| Portable invariant      | What structural guarantee holds in every language?     | Fixed across ports   | Outside code imports a folder only through its edge file.                                                          |
| Current testable policy | What concrete threshold or ban applies today?          | Empirical hypothesis | Cap each source file at 5,000 tokens and ban source comments.                                                      |
| Implementation          | Which tool and script enforce the policy in one stack? | Stack-specific       | Use `dependency-cruiser` in TypeScript, `import-linter` in Python, and `rustc` visibility with `ast-grep` in Rust. |
| Adoption                | How does a team move a repository onto Dunst?          | Operational          | Roll out exemplars first, pin outputs, track monotonic baselines, and run cold-agent probes.                       |

Confusing these layers causes brittle ports. A Go or Java implementation must preserve the portable invariants, should start from the current testable policies unless evidence says otherwise, will replace the implementation tools with stack-native equivalents, and may choose any adoption workflow that stays outside the runtime codebase.

## Core design mechanisms

Dunst combines six mutually reinforcing mechanisms to steer narrow-context contributors.

### Dune's five rules

Dunst adopts Dune's five rules as its structural backbone:

1. "The conventional path requires fewer decisions than a shortcut." Naming, layout, and helper APIs should make the right edit faster than an ad-hoc workaround.
2. "Forbidden dependencies fail mechanically." Runtime boundaries, layer direction, and edge-file encapsulation are enforced by tools, not code review memory.
3. "Every durable value has one obvious writer." Files, stored rows, settings, and external system records each belong to one client module that owns access and write ordering.
4. "New product work adds isolated files rather than branches in shared roots." Feature folders and reserved filenames remove merge conflicts and stop agents from editing shared entrypoints by hand.
5. "Exceptions are narrow, explicit, and reviewed as architecture changes." Every override is scoped to one file or folder, carries a reason and an expiry date, and fails mechanically once expired.

### Deep modules and the deletion test

Following John Ousterhout's model, Dunst prefers deep modules that conceal substantial logic behind small interfaces. A module earns its existence through the deletion test. Imagine deleting it and inlining its code. If its complexity disappears, merge it into its callers. If its complexity reappears across callers, keep it.

Testing follows module depth. Tests assert observable outcomes through the interface, not internal helpers. When two shallow modules merge into one deeper module, the old internal tests are deleted once interface tests cover the behavior. Seams follow the same discipline. A dependency with one concrete adapter keeps its seam private inside the implementation. A public port enters the interface only when two real adapters exist, such as a production remote client and an in-memory test double.

### Locality and bounded context

Agents work over finite context windows and search snippets. Dunst organizes code by feature and owned concept rather than by technical role such as `utils/` or `helpers/`. A feature folder holds the code that changes together, keeping nearby examples relevant. Hard file-size and folder-width caps force wide files and crowded directories to split along concept boundaries into folders with edge files, keeping every read and directory listing bounded.

### Subtraction

In an agent-heavy repository, unneeded text is not harmless. Comments that explain a workaround tell the next agent that the workaround is accepted practice. Stray design notes in markdown drift away from executable checks. Unused exports and dead code pollute search results and create false exemplars.

Dunst prefers subtraction. Delete dead code and forwarding wrappers. Move intent out of comments into clear names, strict types, runtime assertions, behavioral tests, issue trackers, and commit messages. Keep markdown restricted to explicit tracked paths so documentation stays deliberate and maintained.

### Gates over prose

Lauren Tan's trust pyramid places codebase design and static analysis ahead of runtime verification, prose instructions, and human review. Dunst follows that order. Before adding a sentence to `AGENTS.md`, ask whether an executable gate can reject the mistake. Before adding a gate, ask whether a better module boundary or owned helper can remove the bad choice completely. When a gate does reject a change, its diagnostic should name the owner, edge file, command, or replacement function so the contributor does not guess.

### Empirical discipline

Dunst treats its strict policies as hypotheses, not dogma. Zero comments, full lint ceilings, 5,000-token caps, and actionable gate messages are current testable policies. Whether each policy raises the rate of independently correct unattended tasks within a fixed budget is an empirical question. The experiments guide defines the protocol for testing those policies and describes the paired pilot runner shipped in this repository.

## Intellectual lineage and credits

Dunst synthesizes ideas from three primary sources and adds a standalone multi-language specification and evaluation runner.

- **Lauren Tan, ["All Code Is Slop (Except Mine)"](https://ai.engineer/code/2026/talks/lauren-tan) (AI Engineer CODE 2026).** Source of the Dune desktop client framework, the narrow-context contributor model, the five Dune rules, the trust pyramid putting codebase design and static analysis ahead of prose, explicit runtime-directory isolation (`electron-main` and `electron-renderer`), restricting nuanced APIs such as React's `useEffect` to framework internals, and the insight that comments preserve workarounds. Dunst extends Dune into a language-agnostic specification with TypeScript, Python, and Rust reference kits, numeric file and folder caps, 90-day expiring exceptions, monotonic baselines, and a paired evaluation pilot.
- **TigerStyle, [TigerBeetle `TIGER_STYLE.md`](https://github.com/tigerbeetle/tigerbeetle/blob/main/docs/TIGER_STYLE.md).** Source of explicitly ordered design goals (TigerBeetle orders safety, performance, and developer experience), treating simplicity as deliberate revision rather than the first attempt, putting explicit upper bounds on everything, failing fast on invariant violations through assertions, and refusing to accumulate technical debt.
- **John Ousterhout, _A Philosophy of Software Design_.** Source of the deep-module model, distinguishing deep from shallow modules by interface size relative to hidden complexity, evaluating modules by leverage and locality, and treating interfaces as the right boundary for callers and tests.

## Implemented versus open research

The five commitments are enduring. A portable invariant describes the current specification's contract across ports, not an exemption from future experiments. Compare alternative contracts explicitly; never silently weaken the combination under test. The live studies separate product correctness from conformance and show why an improvement in one need not establish the other. The hypothesis inventory lists what remains open.
