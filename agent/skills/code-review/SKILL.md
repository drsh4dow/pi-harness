---
name: code-review
description: Review changes since a base against documented standards and the originating spec. Report each separately.
disable-model-invocation: true
---

# Code review

Keep the original checkout and index read-only. Use `GIT_OPTIONAL_LOCKS=0` there.

If the user requests a solo review or delegation is unavailable, start no workers. Stop and explain why the comment check and independent reviews could not run. Mark the review incomplete if any required worker fails or returns no report.

## Pin the scope

Resolve the supplied ref with `git rev-parse --verify --end-of-options "$ref^{commit}"`. Record `HEAD` and set `base` to the output of `git merge-base <commit> HEAD`. Use the requested paths throughout, or the whole repo by default.

Review `git diff "$base" -- <paths>` against that merge base, including staged and unstaged edits. Add the contents of `git ls-files --others --exclude-standard -z -- <paths>`. Before any delegation, stop and report a missing or invalid ref, a failed comparison, or an empty scope. Untracked files alone count.

## Run the comment check first

Use only the supplied `TMPDIR` for scratch files. Never hardcode a temp path. Resolve `TMPDIR` and the checkout root with `realpath`. Stop before writing if `TMPDIR` is missing, equals the checkout or lies inside it.

1. Create `scratch=$(mktemp -d "$TMPDIR/review.XXXXXXXX")`. Verify its resolved path is strictly under `TMPDIR` and outside the checkout. Run `git clone --no-local` into `"$scratch/repo"`. Verify the resolved clone is inside that scratch directory before using it as a delegate's `cwd`. Stop and report any failed check.
2. Detach at the recorded HEAD. In the clone, replay the original's `git diff --cached --binary HEAD` with `git apply --index`, then `git diff --binary` with `git apply`. Skip empty patches. Copy scoped untracked files by relative path. Preserve modes and symlinks. Never follow links outside the clone.
3. Verify the merge base, HEAD, both diffs and untracked contents match the original. Stop on a mismatch.
4. Read and run `~/.pi/agent/skills/no-comments/SKILL.md` only in the clone. Set each delegate's `cwd` to the clone and pass the pinned scope, including untracked files. Keep all fixes there. If the check fails, stop and report why.
5. Report the check and its patch against the pre-check files separately. Never apply it to the original. Remove the verified scratch directory even on failure.

## Review the original

Read `~/.pi/agent/skills/dunst/SKILL.md`. Find the applicable rules in `CODING_STANDARDS.md`, `CONTRIBUTING.md` and local instructions. Use the supplied spec or a matching `spec.md` or linked issue. Without a requirement to quote, report **Spec absent** and start only Standards.

Start the available reviewers together with `delegate`, one shared group and `instructionsFile: "~/.pi/agent/instructions/code-reviewer.md"`. Set `cwd` to the original checkout. Start each brief with `Read ~/.pi/agent/worker.md before anything else.` Tell each to read `~/.pi/agent/instructions/code-reviewer.md` and `~/.pi/agent/skills/dunst/SKILL.md`, edit nothing and review only its axis. Pass `GIT_OPTIONAL_LOCKS=0`, the pinned diff command and untracked paths. Require each reviewer to read the original diff and files, cite `file:line` and show the failing case for each finding.

- **Standards.** Pass the rules files. Cite the source and rule for each violation. Keep design suggestions distinct from violations.
- **Spec.** Pass the spec path or issue text. Quote the requirement for each omission, incorrect behavior or addition outside scope.

Check the evidence. Report Standards and Spec separately. Say when an axis has no findings or could not be checked.
