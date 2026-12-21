# pi-harness

A personal [Pi](https://github.com/earendil-works/pi) configuration with worker sessions and [Herdr](https://herdr.dev/) panels. Tested only on Linux. Changes may break existing setups.

> [!WARNING]
> [Settings](agent/settings.json) trust projects by default. [SYSTEM.md](agent/SYSTEM.md) allows reversible local work and read-only lookups without asking. Review both before connecting tools or credentials. Read-only workers lose edit, write and delegation tools, but their shell can still write.

**Before pulling the Astra 400k update**, quit Pi. If you have a local `~/.pi/agent/models.json` that Git ignores, move it outside the checkout first. Use `mv -T ~/.pi/agent/models.json ~/.pi-models.bak` with an unused backup name. Git now tracks this file and can overwrite an ignored copy without warning. After pulling, merge your custom providers into the new file. Keep credentials in `agent/auth.json` or environment variables, not in Git.

## Install

You need Linux with systemd user slices, Herdr and [Bun](https://bun.sh/). Quit Pi and back up any existing `~/.pi` first (`mv -T ~/.pi ~/.pi.bak` with an unused backup name).

```bash
bun add -g @earendil-works/pi-coding-agent
git clone https://github.com/drsh4dow/pi-harness.git ~/.pi
cd ~/.pi && bun install
mkdir -p ~/.config/herdr-app/mods ~/.config/herdr-app/layouts
ln -s ~/.pi/herdr/mods/ow-{skills,work,tabs,status} ~/.config/herdr-app/mods/
cp ~/.pi/herdr/layouts/pi-harness.json ~/.config/herdr-app/layouts/
herdr-app do layout.switch --name pi-harness  # with Herdr open
```

In a Herdr tab, run `pi` and use `/login`. Astra is the default. Worker aliases are `astra`, `fable`, `opus` and `neon`. For `neon`, install the Antigravity CLI (`agy`) on your `PATH` and log in. The harness checks agy usage before starting a Neon worker.

After pulling panel changes, relink each changed mod to reload it. From `~/.config/herdr-app/mods`, run `ln -s ~/.pi/herdr/mods/<mod> .<mod>.new && mv -T .<mod>.new <mod>`, replacing `<mod>` with the directory name.

**Migrating from pi-setup?** The old history ends at `v1-final`. To stay on it, run `git remote set-branches --add origin v1 && git fetch origin && git branch -u origin/v1 main` in the old checkout before pulling. To switch, remove the old `~/.config/mise/conf.d/pi-setup-*` links and follow Install. Restore `agent/auth.json` and `agent/sessions/` from your backup to keep logins and history.

## Using the harness

- **Workers.** Click a worker, server or watch in Herdr to see its terminal. Skills shows what each agent loaded. Workers commit locally. The primary can open PRs and run an authorized `gh pr merge` without a second Pi prompt. The harness passes merge arguments through unchanged. GitHub repository rules still apply.
- **Sessions.** `/fork` and `/clone` open a copy in a new tab without stopping the original. `/usage` shows account usage. `/account <name>` switches Claude accounts. Hover over the status bar cost for a breakdown including workers, at model list prices plus Exa charges.
- **Long tasks.** Ask the primary to select `<project>/<work>` with `select_work` (`ow select_work` on agy). To pick up in another session, resume the same folder. `~/.local/state/pi-agent/<project>/<work>/STATE.md` separates `## Agreement` from `## Progress`. Trace shows progress and any `decisions.tsv` entries. Actions shows one card per bullet under `### Waiting on you` in Progress.
- **Skills.** Request a skill with `/skill:<name>`. Use `/skill:dunst` for design, implementation or review, `/skill:dunstify` to adopt [Dunst](https://github.com/drsh4dow/dunst), or `/skill:dunstify maintain` to check for drift. Both ship locally. Of the 53 shipped [skills](agent/skills), 35 appear in the index. The other 18, including `/skill:ketchup`, set `disable-model-invocation: true` in `SKILL.md`. You can still request them.

### GPT fast mode

Priority requests can cost more. Fast mode starts off. Use `/fast` to toggle it for the current session, `/fast 2h` or `/fast 30m` for up to 24 hours, and `/fast status` or `/fast off` to check or stop it. Only OpenAI and OpenAI Codex GPT requests get priority. The footer shows the active mode.

`/fast until 17:00` means today in your system time zone. Add a fixed zone such as `UTC`, `PST` (UTC-08:00), or `PDT` (UTC-07:00). Use `/fast until 17:00 America/Los_Angeles` for daylight saving rules. Pi shows the resolved deadline and rejects past, skipped, or repeated times.

Running workers and continuations follow the primary session's current mode, even through a non-GPT worker. Changes apply to the next eligible request, including the request after a tool returns. They do not interrupt requests already sent. If a worker cannot reach its primary session, it uses standard speed.

Set `fast: false` or `ow delegate --fast false` to opt out for a worker, its descendants, and its continuations. Use `true` to require active authorization at launch. The worker handle shows the mode at launch.

## What reaches the model

Each managed prompt starts with “You are a coding agent operating inside a custom harness.” XML sections follow. Pi and agy load all of [SYSTEM.md](agent/SYSTEM.md) and exactly one role file: [primary.md](agent/primary.md) for the root or [worker.md](agent/worker.md) for levels 2 and 3. Missing, unreadable or blank instructions stop prompt assembly. Workers receive any read-only restriction and the assignment, not the parent's chat. The harness omits ambient project instructions and worker profile prose. Profile frontmatter sets read-only status and model defaults.

Native Pi and agy share three indexes. The harness takes names and descriptions from [principles](agent/principles), [playbooks](agent/playbooks) and [skills](agent/skills) under `~/.pi/agent/`. Trusted project skills stay in the project. Reload after changing a guide. The indexes don't include guide bodies. Native Pi omits the skills index without `read` or `bash`. The agy hook uses its own readers.

Start the brief with the goal and task. The shared prompt already includes subagent routing. A wait timeout leaves workers running. End the turn to receive their results. A group wakes its parent after all members finish.

Native Pi records the managed sections it sends. Only a direct Anthropic subscription request retains the provider's Claude Code prefix. API-key calls, proxies and other models don't get it. Pi sends tool definitions separately. Run `bun run prompts` to inspect `system-prompts.md` without calling a model. The agy capture shows the harness hook, not agy's internal prompt.

The Skills panel tracks guide text in context, not compliance. `bun run usage` counts a native offer after a reply with prompt usage, or an agy offer with a matching session receipt. Unverified offers are unknown. See [guide routing](docs/guide-routing.md) for the acceptance matrix.

## Contributing

Read [AGENTS.md](AGENTS.md), [coding standards](CODING_STANDARDS.md) and the [glossary](GLOSSARY.md). Run `bun run check` before every push.

### Run guide routing scenarios

Live calls spend provider quota. Run from the checkout root with the managed `~/.pi/agent/bin/pi`. The [scenario matrix](docs/guide-routing.md#scenario-matrix-20-starters-and-3-parity) defines the checks.

```sh
bun test --timeout=30000 ./devtools/guide-routing
bun devtools/guide-routing/index.ts --list
bun devtools/guide-routing/index.ts --model astra --out "$(mktemp -d)/results" A1 B2
```

The first command runs offline tests. Fixtures use Python 3 and the E3 replay uses Chromium or Google Chrome. The runner installs `git archive HEAD` in a disposable home on `/dev/shm` for each trial. It runs trusted fixtures, not an OS sandbox. It needs Git, tar, Node, Bun and an executable temporary filesystem.

Choose one of `astra`, `opus` or `neon` and slots from its `--list` line. Astra and Opus use current Pi logins without refreshing them. If Opus OAuth has expired, the runner can use Pi's personal Claude setup-token provider. P1 uses offline credentials. P3 needs `agy`, `herdr-core`, `hc` and an independent agy login available inside each trial. Without that login, report P3 as blocked. Never connect the trial to a live runtime directory or keyring.

Give `--out` a new absolute directory under an existing parent outside the checkout and live configuration. Keep the results private. Each slot gets a `verdict.json`. For `inspect`, check the replies, calls and file changes in the trial's `evidence.json` against the matrix. Exit 0 means all selected slots passed or the runner printed the list. Exit 1 means at least one slot failed, needs inspection or was interrupted. Exit 2 means a usage or runner error.

### Refresh the installed Dunst skills

Change the skills upstream in Dunst, never in `agent/skills/`. `skills-lock.json` records the Git commit and the [skills.sh](https://skills.sh/) content hashes. To update both from a reviewed 40-character commit, run from a clean Pi checkout with `sha` set to that commit:

```sh
set -eu
stage=$(mktemp -d)
(cd "$stage" && npx --yes skills@1.11.0 add "drsh4dow/dunst@$sha" --skill dunst dunstify --agent pi --copy --yes --no-config)
for name in dunst dunstify; do
  mv "agent/skills/$name" "$stage/old-$name"
  mv "$stage/.agents/skills/$name" agent/skills/
done
cp "$stage/skills-lock.json" .
bun run fmt skills-lock.json
bun run test:skills
bun run check
```

Review and commit both installed directories with the lock. Revert that commit to roll back. Pi's `devtools/{expiry,file-size,markdown,width}.sh` are adopted application files. Port changes to them separately.
