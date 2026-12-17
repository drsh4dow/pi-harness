---
name: code-review
description: 'Review the changes since a fixed point (commit, branch, tag, or merge-base) along two axes: Standards (does the code follow this repo''s documented coding standards?) and Spec (does the code match what the originating issue/spec asked for?). Runs both reviews in parallel sub-agents and reports them side by side. Use when the user wants to review a branch, a PR, work-in-progress changes, or asks to "review since X".'
disable-model-invocation: true
---

Two-axis review of the changes since a fixed point the user supplies:

- **Standards**: does the code conform to this repo's documented coding standards?
- **Spec**: does the code faithfully implement the originating issue / spec?

Both axes run as **parallel sub-agents** so they don't pollute each other's context, then this skill aggregates their findings. Start every sub-agent with a fresh context window.

For the issue tracker, use the project's `docs/agents/issue-tracker.md` or `AGENTS.md`.

## Process

### 1. Pin the fixed point

Whatever the user said is the fixed point (a commit SHA, branch name, tag, `main`, `HEAD~5`, etc.). If they didn't specify one, ask for it.

Keep the original checkout and index read-only. Use `GIT_OPTIONAL_LOCKS=0` there. Use the requested paths throughout, or the whole repo by default.

Before going further, confirm the fixed point resolves (`git rev-parse --verify --end-of-options "$ref^{commit}"`). Record the result as `commit`, record `HEAD` and pin their merge base with `git merge-base "$commit" HEAD`. Stop if the checkout moves during review.

The diff is `git diff --merge-base "$commit" -- <paths>` plus the untracked files (`git ls-files --others --exclude-standard -z -- <paths>`). List the commits with `git log "$commit..HEAD" --oneline -- <paths>`.

Confirm the diff is non-empty. Untracked files alone count. A bad ref, failed comparison or empty diff should fail here, not inside two parallel sub-agents.

If the user requests a solo review or delegation is unavailable, start no workers. Stop and explain why the comment check and independent reviews could not run. Mark the review incomplete if any required worker fails or returns no report.

### Run the comment check first

Use only the supplied `TMPDIR` for scratch files. Never hardcode a temp path. Resolve `TMPDIR` and the checkout root with `realpath`. Stop before writing if `TMPDIR` is missing, equals the checkout or lies inside it.

1. Create `scratch=$(mktemp -d "$TMPDIR/review.XXXXXXXX")`. Verify its resolved path is strictly under `TMPDIR` and outside the checkout. Run `git clone --no-local` into `"$scratch/repo"`. Verify the resolved clone is inside that scratch directory before using it as a delegate's `cwd`. Stop and report any failed check.
2. Detach at the recorded HEAD. In the clone, replay the original's `git diff --cached --binary HEAD -- <paths>` with `git apply --index`, then `git diff --binary -- <paths>` with `git apply`. Skip empty patches. Copy scoped untracked files by relative path. Preserve modes and symlinks. Never follow links outside the clone.
3. Verify the merge base, HEAD, both diffs and untracked contents match the original. Stop on a mismatch.
4. Read and run `~/.pi/agent/skills/no-comments/SKILL.md` only in the clone. Set each delegate's `cwd` to the clone and pass the pinned scope, including untracked files. Keep all fixes there. If the check fails, stop and report why.
5. Report the check and its patch against the pre-check files separately. Never apply it to the original. Remove the verified scratch directory even on failure.

Read `~/.pi/agent/skills/dunst/SKILL.md` for the review of the original.

### 2. Identify the spec source

Look for the originating spec, in this order:

1. Issue references in the commit messages (`#123`, `Closes #45`, GitLab `!67`, etc.), fetched via the workflow in the tracker doc.
2. A path the user passed as an argument.
3. A spec file such as `spec.md` or one under `docs/`, `specs/`, or `.scratch/` matching the branch name or feature.
4. If nothing is found or there is no requirement to quote, skip the **Spec** sub-agent and report "Spec absent: no spec available".

### 3. Identify the standards sources

Search the repo for every file that documents how code should be written. When `CODING_STANDARDS.md` or `CONTRIBUTING.md` exists, it must be on the list.

On top of whatever the repo documents, the Standards axis always carries the **smell baseline** below: a fixed set of Fowler code smells (_Refactoring_, ch.3) that applies even when a repo documents nothing. Two rules bind it:

- **The repo overrides.** A documented repo standard always wins; where it endorses something the baseline would flag, suppress the smell.
- **Always a judgement call.** Each smell is a labelled heuristic ("possible Feature Envy"), never a hard violation. Like any standard here, skip anything tooling already enforces.

Each smell reads _what it is_ `→` _how to fix_; match it against the diff:

- **Mysterious Name**: a function, variable, or type whose name doesn't reveal what it does or holds. `→` rename it; if no honest name comes, the design's murky.
- **Duplicated Code**: the same logic shape appears in more than one hunk or file in the change. `→` extract the shared shape, call it from both.
- **Feature Envy**: a method that reaches into another object's data more than its own. `→` move the method onto the data it envies.
- **Data Clumps**: the same few fields or params keep travelling together (a type wanting to be born). `→` bundle them into one type, pass that.
- **Primitive Obsession**: a primitive or string standing in for a domain concept that deserves its own type. `→` give the concept its own small type.
- **Repeated Switches**: the same `switch`/`if`-cascade on the same type recurs across the change. `→` replace with polymorphism, or one map both sites share.
- **Shotgun Surgery**: one logical change forces scattered edits across many files in the diff. `→` gather what changes together into one module.
- **Divergent Change**: one file or module is edited for several unrelated reasons. `→` split so each module changes for one reason.
- **Speculative Generality**: abstraction, parameters, or hooks added for needs the spec doesn't have. `→` delete it; inline back until a real need shows.
- **Message Chains**: long `a.b().c().d()` navigation the caller shouldn't depend on. `→` hide the walk behind one method on the first object.
- **Middle Man**: a class or function that mostly just delegates onward. `→` cut it, call the real target direct.
- **Refused Bequest**: a subclass or implementer that ignores or overrides most of what it inherits. `→` drop the inheritance, use composition.

### 4. Spawn both sub-agents in parallel

Issue both sub-agent calls together with `delegate`, one shared group and `instructionsFile: "~/.pi/agent/instructions/code-reviewer.md"`, and aggregate the reports they return. Pass both `model` and `thinking` from the **Judgment and prose** row of Subagents in `~/.pi/agent/SYSTEM.md`. Set `cwd` to the original checkout.

Start each brief with `Read ~/.pi/agent/worker.md before anything else.` Tell each to read `~/.pi/agent/instructions/code-reviewer.md` and `~/.pi/agent/skills/dunst/SKILL.md`, edit nothing and review only its axis. Pass `GIT_OPTIONAL_LOCKS=0`, the pinned scope and untracked paths. Require each reviewer to read the original diff and files, cite `file:line` and show the failing case for each finding.

**Standards sub-agent prompt** should include:

- Both diff commands and the commit list.
- The list of standards-source files you found in step 3, **plus the smell baseline from step 3** pasted in full (the sub-agent has no other access to it).
- The brief: "Report, per file/hunk where relevant, (a) every place the diff violates a documented standard: cite the standard (file + the rule); and (b) any baseline smell you spot: name it and quote the hunk. Distinguish hard violations from judgement calls: documented-standard breaches can be hard, but baseline smells are always judgement calls, and a documented repo standard overrides the baseline. Skip anything tooling enforces."

**Spec sub-agent prompt** should include:

- Both diff commands and the commit list.
- The path or fetched contents of the spec.
- The brief: "Report: (a) requirements the spec asked for that are missing or partial; (b) behaviour in the diff that wasn't asked for (scope creep); (c) requirements that look implemented but where the implementation looks wrong. Quote the spec line for each finding."

If the spec is missing, skip the Spec sub-agent and note this in the final report.

### 5. Aggregate

Check the evidence. Present the two reports under `## Standards` and `## Spec` headings, verbatim or lightly cleaned. Do **not** merge or rerank findings, because the two axes are deliberately separate (see _Why two axes_).

End with a one-line summary: total findings per axis, and the worst issue _within each axis_ (if any). Don't pick a single winner across axes: that's the reranking the separation exists to prevent.

## Why two axes

A change can pass one axis and fail the other:

- Code that follows every standard but implements the wrong thing `→` **Standards pass, Spec fail.**
- Code that does exactly what the issue asked but breaks the project's conventions `→` **Spec pass, Standards fail.**

Reporting them separately stops one axis from masking the other.
