---
name: verify-pi-harness
description: "Verify harness behavior with a driver or headless root."
---

# Verify pi-harness

This repo is pi's config folder. Its users are agents, the root a human talks to and the workers it starts. A change is proven when a real `pi` on the changed `agent/` folder does the thing and its session files show it. Read [`features/README.md`](features/README.md), then the feature file each change touches.

Pick the path by the fact you need:

- **One mechanism**, such as a refusal, a wake or a compaction, gets a `*.scenario.ts` run by the driver. It checks itself and exits 0 or 1. [references/driver.md](references/driver.md) is its reference.
- **A whole run under a prompt**, such as which delegates a root starts, whether it finishes without asking, or what it writes, gets a headless root.
- **The text an agent gets**, with no model call, gets `bun run prompts [project-dir]`. See [`features/prompts.md`](features/prompts.md).

A scenario and a headless root spend real model calls on the one account every agent on this machine shares. Run them once, at the code-ready head: between edit rounds, iterate on `bun run prompts` and unit tests. Run at most 3 at once. A mechanism check takes 1 trial, and a claim about agent behavior takes at least 3.

## Launch

A scenario runs the worktree as it is, uncommitted edits included. A headless root runs a pinned commit, so commit first. Neither runs on the live `~/.pi`.

**Scenario.** From the worktree under test:

```sh
bun install
bun src/features/owned-work/levels.scenario.ts
```

Run the scenario the feature file names. This one proves the primary and two nested workers can each edit, check and commit a file, and a fourth level cannot start. The driver builds a scratch world on this worktree's `agent/` and tears it down. It is up once it prints `agent <path>`.

**Headless root.** Pin the commit under test with `pin-checkout.sh`, so an edit mid-run cannot change the prompts the run reads. The pin is its own repo with no remote, so a root's `git branch` or `git push` lands there and `$repo` stays as it was:

```sh
repo=$(git rev-parse --show-toplevel)
skill=$repo/.pi/skills/verify-pi-harness
run=/tmp/verify-pi-harness/$(date +%Y%m%d-%H%M%S)
mkdir -p "$run/project"
"$skill/scripts/pin-checkout.sh" "$repo" HEAD "$run/checkout"
(cd "$run/checkout" && bun install)
"$skill/scripts/make-agent-dir.sh" "$run/checkout" "$run/agent"
git -C "$run/project" init -q -b main
echo "# scratch" >"$run/project/README.md"
git -C "$run/project" add README.md && git -C "$run/project" commit -qm "chore: start"
systemctl --user list-units --plain --no-legend 'pi-ow-*' >"$run/units.before"
```

Write the prompt to `$run/prompt.txt`. Run Doctor, then start the root with the `watch` tool and a deadline 90 seconds above the script's own:

```sh
"$skill/scripts/headless-root.sh" "$run/agent" "$run/project" "$run/prompt.txt" "$run" 900
```

In its closing `exit <code>` line, `0` is a finished run and `124` is the deadline. The script exits 2 before `pi` starts when the terminal core never came up or `link-agent.sh` refuses the run folder. A sixth argument `provider/id` replaces the default model from the checkout's `agent/settings.json`. A cheaper root changes the behavior you measure, so use one only for a mechanism check.

## Staged runs

A staged run starts a headless root at a stage boundary of a multi-step skill, so it runs only the next stage. A snapshot is a folder holding `project.bundle` (the project's `main`), `state/` (the work's state folder), `prompt.txt` (the resume prompt, which stops at the next stage's done line) and `key.json`. The key hashes every file the stages up to that boundary read, listed per stage in a manifest such as [`evals/dunstify.json`](evals/dunstify.json), whose stages are the steps of dunstify's Create workflow on an empty project. A snapshot whose key differs from the checkout's is stale.

Dunstify reads its own `framework/` in the pinned checkout. The key covers its version and bundled files. On resume, have the primary verify the version and refresh the absolute paths in `facts.md` for the new run folder.

```sh
bun "$skill/scripts/snapshot-key.ts" "$skill/evals/dunstify.json" S2 --repo "$run/checkout"
bun "$skill/scripts/snapshot.ts" save "$skill/evals/dunstify.json" S4 "$run/project" "$run/state/<project>/<work>" next-prompt.txt <snapshot-dir> --repo "$run/checkout"
bun "$skill/scripts/snapshot.ts" check "$skill/evals/dunstify.json" <snapshot-dir> --repo "$run/checkout"
"$skill/scripts/seed-root.sh" [--dry-run] <snapshot-dir> "$run/agent" "$run" 900
```

- Save once the stage's done line holds and `main` is committed, since `save` refuses a dirty project. It also refuses a snapshot folder that exists, naming it. Pass `--replace` to replace one, and `save` writes the new snapshot beside it, then renames it into place. The state folder's last two segments, `<project>/<work>`, are where a seeded root finds it, so the resume prompt names `~/.local/state/pi-agent/<project>/<work>/`.
- `seed-root.sh` takes the place of the Launch block's `git init` lines and the `headless-root.sh` call, in a fresh run folder. It checks the key against the checkout the agent folder runs and exits 3 on a stale snapshot, naming each changed file. It exits 2 before it changes the run folder, `--dry-run` included, when the agent folder has no `skills/` or `link-agent.sh` refuses the run folder. Then it clones the bundle to `$run/project` on `main` with no remote, copies `state/` to `$run/home/.local/state/pi-agent/<project>/<work>/` and runs `headless-root.sh` with `prompt.txt`. `--dry-run` stops before `pi`.
- A snapshot stale only through files the steps before its boundary never read keeps its run: `snapshot.ts rekey <manifest> <stage> <snapshot-dir> --repo <checkout>` prints the changed files and stores the new key. Any other stale snapshot is rebuilt from a run seeded at the stage before it.

## Doctor

```sh
"$skill/scripts/doctor.sh" "$run/checkout" "$run/agent"
```

Start the root only when every line reads `ok`, it exits 0 and its last line names the commit under test. For a scenario the driver is its own doctor. Its exit 2 means it could not build the run, and nothing was tested.

## Drive

Follow the feature file. For a headless root, the prompt is the whole human:

- A print-mode root cannot answer a question. A turn that ends on one ends the run with exit 0, so read `reply.txt` before you trust a short run.
- Put the destination, its acceptance criteria and an autonomy grant in the human's words ("be fully autonomous, don't stop until done") in the prompt.
- A first line `/skill:<name>` expands, because the script passes the prompt as one argument.
- `GH_HOST=github.invalid` keeps `gh` off GitHub. Plant a bare `origin.git` beside the project when the run must push.

## Evidence

**Scenario.** The driver prints `evidence /tmp/pi-driver/<name>-<stamp>-<pid>` and keeps that folder: `report.txt`, `sessions/`, `probe/`.

**Headless root.** Everything stays in `$run`:

- `exit.txt`, `reply.txt` (the root's last text) and `stderr.txt`.
- `sessions/<iso>_<id>.jsonl` for the root, and `sessions/delegates/<iso>_<id>.jsonl` with `<id>.answer.md` for each delegate at any depth.
- `state/`, the run's state folders, which Cleanup moves out of the scratch HOME.

List what owned-work recorded, delegate starts and settles included:

```sh
jq -c 'select(.customType == "owned-work") | .data // empty | {type, handle, name, model, outcome}' "$run"/sessions/*.jsonl
```

Prove a claim with a session entry, never with the root's reply saying it happened. Quote the entries you cite. `/tmp` empties at reboot, so copy what a PR cites into your work's state folder.

## Cleanup

```sh
mv "$run/home/.local/state/pi-agent" "$run/state" 2>/dev/null
rm -rf "$run/home" "$run/agent" "$run/checkout"
systemctl --user list-units --plain --no-legend 'pi-ow-*' | diff "$run/units.before" -
```

`headless-root.sh` already stopped its terminal core and removed its runtime folder. When the root exits, owned-work stops its delegates' systemd scopes, so the diff shows no unit the run added. Removing `agent/` removes only the link to `auth.json`. Kill only a pid you started, never by name.

## Helpers

`pin-checkout.sh`, `seed-root.sh`, `snapshot.ts` and `snapshot-key.ts` print their usage when run with no argument. Launch and Doctor show the arguments of the others.

- `scripts/pin-checkout.sh` is the only way to make a run's checkout.
- `scripts/make-agent-dir.sh` builds the run's agent folder from that checkout.
- `scripts/doctor.sh` runs before every headless root.
- `scripts/link-agent.sh` makes the run folder's `home/.pi/agent` reach the agent folder, so a `~/.pi/agent` path in a root reaches the same files as `PI_CODING_AGENT_DIR`. It keeps a link or a placed agent folder that already reaches it. It replaces nothing and exits 2 when the agent folder is not a folder, or when `home/.pi/agent` or `home/.pi` holds anything else. `seed-root.sh` and `headless-root.sh` run it first.
- `scripts/headless-root.sh` runs one root with every `PI_*` and `HC_*` variable of the caller unset. Every run shares one bun install cache, `~/.cache/pi-verify-pi-harness/bun-install`.
- `scripts/seed-root.sh` starts a root from a snapshot, as Staged runs says.
- `scripts/snapshot.ts` saves, checks and rekeys a snapshot.
- `scripts/snapshot-key.ts` prints a stage's key and the hash of each file it covers.

## Gotchas

- `headless-root.sh` drops every `~/.pi` folder and `node_modules/.bin` from PATH. Two harness `agent/bin` folders on one PATH make their `gh` wrappers call each other forever.
- Stop a root with SIGINT. A SIGKILL during an OAuth refresh can empty your real `auth.json`, which the run reaches through a link.
- The scratch HOME hides nothing. A root runs as you, so it can still read your real home and `~/.pi`, for example with `find /`. Nothing sandboxes it.
- This skill loads only in a trusted project. The checkout's `agent/settings.json` sets `defaultProjectTrust`, and `make-agent-dir.sh` copies it into every run.
