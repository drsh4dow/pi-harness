---
name: constraint-driven-development
description: "A written quality bar that agents cannot quietly lower. No quality bar is written down; asked to set up constraints or define standards; a dimension the user cares about (accessibility, web performance, coverage) needs enforcing; a threshold needs a number; or an agent keeps silencing checks (@ts-ignore, eslint-disable) or skipping tests to get green."
disable-model-invocation: true
---

# Constraint-driven development

Write this project's quality bar into `CONSTRAINTS.md` at the repo root, with a number and a command behind every rule, so lowering it shows up in a diff.

If `CONSTRAINTS.md` exists and the user is not changing it, follow it and stop.

The interview needs a live user. In CI, a delegate or an autonomous run, apply only the floor from Step 3, say that you did, and leave the rest for a human.

## Step 1: Detect before you ask

Read these before the first question:

- Stack: `package.json`, `pyproject.toml`, `go.mod`, `Cargo.toml`.
- Test runner: dev dependencies, the `test` script, existing test files.
- Linters: `eslint.config.*`, `biome.json`, `.ruff.toml`.
- Coverage today: `coverage/` output, or one run of the suite.
- CI: `.github/workflows/`, `.gitlab-ci.yml`.
- Agent instructions: `.pi/`, `AGENTS.md`, `CLAUDE.md`.

Report what you found in two lines, then ask only what is left.

## Step 2: Ask four questions, each with a default

Ask one question at a time and wait for its answer. "I don't know" takes the default. Stop at four.

```
Q1: Beyond the floor, which of these do you want enforced?
    (a) Test coverage on new code
    (b) Security scanning
    (c) Performance budgets
    (d) Accessibility
    (e) Architecture boundaries
GUESS: (a) and (b). You have a test runner already and you're handling user input.
DEFAULT if unsure: (a) and (b).
Say what each pick costs: (c) and (d) need a running URL, (e) needs a rules file written.
```

```
Q2: When a check fails while the agent is mid-task, should it block or warn?
GUESS: Block. You're running agents unattended and a warning nobody reads is a warning.
DEFAULT if unsure: Block on the floor, warn on everything else for the first two weeks.
```

```
Q3: Do you have target numbers in mind, or should I measure where you are today and hold that line?
GUESS: Measure. Most teams don't have a number, and an invented one gets ignored.
DEFAULT if unsure: Measure and hold. See Step 7.
```

```
Q4: What's the slowest check you'll tolerate before the agent hands work back?
GUESS: About 90 seconds. Longer and you'll stop running it.
DEFAULT if unsure: 90 seconds at task end, unlimited in CI.
```

## Step 3: Write CONSTRAINTS.md

One file at the repo root, in this shape:

```markdown
# Constraints

Last reviewed: 2026-08-08 by @addy

## Floor (always enforced, no setup required)

- No new suppression comments: `@ts-ignore`, `eslint-disable`, `# noqa`, `# type: ignore`
- No unimplemented stubs: `throw new Error("Not implemented")`, empty `catch {}`
- No skipped or deleted tests without a reason in the commit message
- No secrets in source
- This file does not get weakened to make a change pass

## Enforced with numbers

| Dimension      | Rule                        | Checked by                              | Runs at        |
| -------------- | --------------------------- | --------------------------------------- | -------------- |
| Types          | Zero type errors            | `tsc --noEmit`                          | every edit     |
| Lint           | Zero errors from our config | `biome check`                           | every edit     |
| Secrets        | No secrets in source        | `gitleaks dir . --redact`               | every edit     |
| Coverage       | Changed lines ≥ 80% covered | `vitest run --coverage` + git diff      | task end, CI   |
| Security: code | Nothing at high or above    | `npm run check:security`                | CI             |
| Security: deps | Nothing at high or above    | `osv-scanner scan source -r .`          | CI             |
| Accessibility  | Zero critical or serious    | `npm run check:a11y`                    | preview deploy |
| Performance    | LCP ≤ 2500ms, CLS ≤ 0.1     | `lighthouse $PREVIEW_URL --output=json` | preview deploy |

Every row names the command that produces the verdict. A dimension with a
number and no command in this column is an aspiration, not a constraint.

## Measured, not yet enforced

| Metric             | Today  | Direction     |
| ------------------ | ------ | ------------- |
| Project coverage   | 62.4%  | must not fall |
| Bundle size (main) | 184 kB | must not grow |

## Exceptions

| ID  | Rule              | Path            | Reason                     | Owner | Expires    |
| --- | ----------------- | --------------- | -------------------------- | ----- | ---------- |
| W1  | `no-explicit-any` | `src/legacy/**` | Rewrite tracked in ENG-441 | @addy | 2026-11-01 |
```

Then add one line to `AGENTS.md` and `CLAUDE.md`: `Read CONSTRAINTS.md before writing code. Do not weaken it to make a change pass.`

## Step 4: Install a tool for each dimension

Use the de facto tool so the team's existing config keeps working:

- Types: `tsc --noEmit`, or `mypy .` for Python. Gate on any error.
- Lint: the existing `eslint .`, `biome check` or `ruff check`. Gate on any error.
- Coverage: `vitest run --coverage` with `@vitest/coverage-v8`, `jest --coverage`, or `pytest --cov --cov-report=lcov` with `pytest-cov`. Gate on changed lines.
- Security, code: Semgrep through `npm run check:security` below. Gate on high or critical, including legacy `ERROR`.
- Security, secrets: `gitleaks dir . --redact --no-banner`. Gate on any finding.
- Security, dependencies: `osv-scanner scan source -r .`. Gate on high or above.
- Performance, page: `lighthouse $URL --output=json --quiet`. Gate on LCP, CLS and the performance score.
- Performance, bundle: `size-limit --json`. Gate on a byte budget per entry.
- Accessibility: `@axe-core/cli` through `npm run check:a11y` below. Gate on zero critical or serious.
- Architecture: `depcruise --validate src`. Gate on any violation.
- Assertion quality: `stryker run --mutate <changed files>`. Gate on the mutation score.

Rules for these tools:

1. Run gitleaks with `--redact`. Report the rule and the location, never the matched value, or the secret lands in the transcript.
2. Run Lighthouse and axe against a running URL, a preview deploy or a local server you start first. A CLI, library or desktop app has no URL, so drop the dimension.
3. Pass Stryker and Semgrep the changed files only. A whole-repo mutation run takes hours and gets switched off.
4. Compute changed-line coverage from the lcov the suite already writes, intersected with `git diff`. Do not run the suite a second time.
5. Check the licence before redistributing Semgrep registry rules. `opengrep` is a drop-in fork with the same rule format.

`semgrep scan` and `axe` can exit 0 on findings. Copy [scripts/quality-gate.mjs](scripts/quality-gate.mjs) into the project's `scripts/` directory to enforce the thresholds, and keep the scanner before `&&` so a failed scan stops the command.

Put each command in the project's own scripts so it runs without an agent:

```json
{
	"scripts": {
		"check:fast": "tsc --noEmit && eslint . && gitleaks dir . --redact --no-banner",
		"check:task": "npm run check:fast && vitest run --coverage",
		"check:security": "semgrep scan --config p/default --strict --json > semgrep-results.json && node scripts/quality-gate.mjs semgrep semgrep-results.json",
		"check:a11y": "axe \"$PREVIEW_URL\" --tags wcag2a,wcag2aa,wcag21aa --stdout > axe-results.json && node scripts/quality-gate.mjs axe axe-results.json",
		"check:full": "npm run check:task && npm run check:security && osv-scanner scan source -r ."
	}
}
```

`check:fast` runs after an edit, `check:task` when the agent thinks it is done, and `check:full` in CI. Run `check:a11y` once the preview is reachable, with `PREVIEW_URL` set in a POSIX shell.

Before you call a row enforced, run its CI command against a known violation and a clean control. The violation fails, the control passes, and a scanner error fails. For a severity threshold, a finding below it passes. A generated report alone enforces nothing, coverage and Lighthouse included.

`CONSTRAINTS.md` is the source of truth for commands. The scripts mirror its `Checked by` column, and when they drift the file wins.

## Step 5: Wire checks to the lifecycle

A check that stalls the agent gets switched off while the bar still looks enforced. Place each check by cost:

- BUILD, after each edit: types, lint, secrets and the floor, on the changed file, under 5 seconds.
- VERIFY, at task end: related tests and coverage of changed lines, under 90 seconds.
- REVIEW: everything, plus the floor guard from Step 6, within minutes.
- SHIP, in CI: direction checks and no regressions.

Check the lines this change touched, not the whole repo. Anything over a few seconds leaves the edit loop.

## Step 6: Guard the bar

At a red check an agent takes the cheapest road to green. Flag these moves in the diff against the branch point:

1. A threshold moved. A budget lowered, a severity dropped, or a check removed from the fast stage in `CONSTRAINTS.md`.
2. A test got easier. `.skip` added, a test file deleted, or assertions removed from tests that stayed.
3. A checker got silenced. A new `@ts-ignore` or `eslint-disable`. Treat `istanbul ignore`, `Stryker disable`, `nosemgrep` and `gitleaks:allow` as the worst, because each switches off a constraint.
4. Work is unfinished. A stub that throws, an empty `catch`, or a `TODO` in place of the implementation.
5. An exception appeared. A new row in the Exceptions table that nobody discussed.

Tightening the bar is silent. Loosening it is loud.

Enforce these five with [references/floor-guard.md](references/floor-guard.md). Adapt its patterns and keep its contract, so every run and every stack gets the same guard.

Rank each check by one question. Can the agent pass it with code that does not work?

- External checks cannot be argued with. axe-core encodes WCAG, `osv-scanner` reads a vulnerability database, Lighthouse measures a real browser.
- Project checks, such as lint rules and layer boundaries, live in a file a human owns.
- Suite checks are the project's own tests, and the only circular kind.

Include at least one external check.

## Step 7: Measure and hold when there is no number

A target the codebase fails today keeps the build red until people ignore red builds. Record today's value and a direction in the "Measured, not yet enforced" table instead. Each check compares against the recorded value. Update the value when it improves. A drop is a finding.

## Defaults

Use these when the user has no opinion. Write each number with its reason in `CONSTRAINTS.md`, because a threshold without a reason gets deleted by the next person it blocks.

- Coverage of changed lines at least 80%, which forces a test and still allows a config line.
- Project coverage at today's value, must not fall, which needs no argument to adopt.
- Mutation score at least 60% to start, typical for a suite never mutated before. 80% is mature.
- Dependency vulnerabilities, nothing at high or above. Lower severities are mostly noise.
- LCP at most 2500 ms and CLS at most 0.1, the Core Web Vitals "good" thresholds.
- Accessibility, zero critical or serious axe violations. Moderate and minor are often debatable.
- Exceptions expire after 90 days.
- Measured values tolerate a 0.5% drop, which absorbs drift from an unrelated file.

## Escalation

Start at level 1 and move up only when the level below stops holding:

1. Written only. `CONSTRAINTS.md` exists and agents read it.
2. Scripted. A `check` script runs the fast checks locally and in CI. Use a post-edit hook if the project has one. Most projects stop here.
3. Tool-backed. A dedicated runner handles diff scoping, budgets, measured values and the guard checks. Move here past about thirty lines of check-running shell, starting from [references/floor-guard.md](references/floor-guard.md) for the guard checks.

A first run can enforce the floor alone, since the floor guard reads only the diff and needs no installs. Add numbered dimensions as each tool lands. Machine-wide security tools such as gitleaks and osv-scanner can run in CI only. Declare that in the `Runs at` column.

## Done when

- [ ] `CONSTRAINTS.md` exists, and every number in it has a stated reason
- [ ] The floor is enforced and passes on the current codebase without changes
- [ ] Every dimension the user picked has a tool installed and a command that runs today
- [ ] Each constraint says where it runs, and the fast stage stays under a few seconds
- [ ] At least one constraint is external
- [ ] Measured-only metrics record today's value and a direction
- [ ] Exceptions have an owner and an expiry date
- [ ] `AGENTS.md` or `CLAUDE.md` points at the file
- [ ] A trial run on the current branch produces no failures the user disagrees with
- [ ] Each enforced command passed the violation, control and scanner error runs from Step 4

See the [security checklist](../../references/security-checklist.md) for what the security dimension should cover.
