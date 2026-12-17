---
name: wizard
description: Generate an interactive bash wizard that walks a human through steps only they can perform. Use when provisioning infrastructure, setting up credentials or CI secrets, walking an unfamiliar third-party dashboard, or running a one-off migration or cutover. Don't invoke this for steps the agent can perform itself.
disable-model-invocation: true
---

# Wizard

A **wizard** is a bash script that walks a human, step by step, through a manual procedure that's tedious to do by hand and tedious to re-explain to an AI every time. It shows each URL, says exactly what to click and copy, captures the values, writes local tokens to `.env`, leaves GitHub secrets to the human, confirms at every stage, and shows how many stages are left. It might configure third-party services, run a one-off migration, or move the project from one state to another.

The delightful UX is already solved by [template.sh](template.sh): stage-by-stage progress, confirmation gates, manual URL opening, hidden secret entry, idempotent `.env` upserts, manual GitHub secret and variable steps, and a closing summary. **Your job is only to scope the procedure and author its stages.** Each library helper above the `STAGES` marker is identical in every wizard; that consistency is the point: never hand-edit it.

A wizard is ephemeral by default: built for one run, saved to a scratch or `scripts/` path, deleted when the job's done. Commit it only when the user wants a repeatable setup path that should live in the repo.

## Process

### 1. Scope the procedure

Work out every manual step the human must take and every value that gets captured along the way. Read the repo first, don't ask cold:

- For setup: public instructions in `README` and key names in `.github/workflows/*` (`secrets.*` / `vars.*` references). Never read `.env*`, logs, secret stores or credential variables. Never request, copy or print a credential. For Stripe, default to test keys and local setup.
- For a migration or transition: the current state, the target state, and the irreversible actions between them.

Then show the user the ordered list of stages and the values each produces, and confirm: they may add, drop, or reorder. If a destination is unclear, leave that step manual.

**Done when:** every stage is named in order, and for each captured value you know (a) where the human gets it, (b) where it's written (`.env`, a GitHub secret, both, or nowhere; some stages are pure actions), and (c) whether it's secret (hidden entry) or public.

### 2. Map each stage's journey

For each stage, write the precise path a human follows: which URL to open, what to do there, where a value is shown, which variable it fills: e.g. "Dashboard `→` Developers `→` API keys `→` Reveal test key `→` copy". Where you don't actually know the current UI or the exact command, say so and ask the user or check the docs: never invent steps that may not exist.

**Done when:** every stage traces to concrete instructions a stranger could follow.

### 3. Author the wizard

Copy `template.sh` to a fresh file with `mktemp "${TMPDIR:-/tmp}/wizard.XXXXXXXX.sh"`, unless the user named a new script path. Never overwrite a file. Author stages only in `run_wizard`. Use single-quoted literals for supplied text. Rewrite text containing apostrophes. Never turn supplied text into shell code. Replace the example stage with one `stage` per step, in dependency order. Use the library helpers: `stage`, `say`/`step`, `open_url`, `ask`/`ask_secret`, `write_env`, `set_secret`/`set_var`, `pause`/`confirm`. Set `TOTAL_STAGES` to the number of stages you wrote.

Hold the bar the template sets: show the URL before asking for its value, use `ask_secret` for anything secret, `write_env KEY "$REPLY"` for each local token immediately after capture, `set_secret`/`set_var` with names only for manual steps CI actually needs, and `confirm` before any irreversible action. Each `stage` clears the screen so only the current step is visible: keep a stage to one focused task so nothing the human needs scrolls away. Leave helper bodies untouched. Omit only unused helpers from the generated copy if ShellCheck flags them (SC2329).

### 4. Verify and hand off

- `bash -n -- "$script"`; run `shellcheck` if available, including via `mise x shellcheck@0.11.0 -- shellcheck "$script"` if already installed. Install nothing. Fix any failures.
- `chmod 700 -- "$script"`.
- Only the user runs it. Never run or source any part of it, even with dummy input. Do not open a browser, perform the procedure, write `.env` or change CI. Trace it statically instead: check stage count, key names, destinations and quoting. Every value from step 1 is captured and lands where step 1 said, and every `set_secret` name exactly matches a `secrets.*` reference in CI.
- Report the checks and what the script will change. Tell the user how to run it from the project root and to keep `.env` out of version control. If it's a repeatable setup path, commit it and link it from the README so the next person runs the script instead of asking an AI.
