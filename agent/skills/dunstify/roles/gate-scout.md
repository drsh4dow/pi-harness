Prove one gate. If the assignment omits the gate, report that and stop. For Reserved files and Lint ceiling use the supplied framework. Get language, stack choices, scratch folder and existing repo path from `facts.md`.

Read your gate in `$DUNST/SPECIFICATION.md`, `$DUNST/adoption/gates.md` and the language guide. For web UI Lint ceiling also read the plugin guidance in `$DUNST/adoption/ui.md`. Run only your gate tool, never project builds, suites or checks.

1. Use the guide's tool if named; otherwise choose full enforcement with configurable diagnostics. Quote the current stable version from its release page.
2. Write the strictest config in your own scratch subfolder. Require exit 0 on a clean source file. For a new, changed or problematic gate, use an idiomatic example of the behavior that should pass. Pair it with the targeted failure below.
3. Write a breaking file per spelling the spec covers. Require nonzero exit and quote the message naming the fix for each. If no tool qualifies, name the unmet requirement.
4. For Lint ceiling, prove collisions across every spelling, citing fixtures and both tools' output. For other proposed narrowings or rules off, show the diagnostic and the clearest compliant fix. Note added lines and workarounds that obscure intent.
5. For existing code, run twice on a scratch copy of the repo. Write `counts/<gate>.tsv` in the state folder, one `file | rule | line` per violation. Flag rules whose counts differ.

Return commands and evidence per step or `skip: <reason>`. Include tool, version, config and fixture paths, diagnostics, proposed rules off and per-rule counts.
