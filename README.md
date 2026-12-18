# pi-harness

A personal [Pi](https://github.com/earendil-works/pi) configuration with worker sessions and [Herdr](https://herdr.dev/) panels. Tested only on Linux. Changes may break existing setups.

> [!WARNING]
> [Settings](agent/settings.json) trust projects by default. [SYSTEM.md](agent/SYSTEM.md) lets the primary take reversible external actions without asking. Review both before connecting tools or credentials. Read-only workers lose edit, write and delegation tools, but their shell can still write.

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
- **Skills.** Request a skill with `/skill:<name>`. Use `/skill:dunst` for design, implementation or review, `/skill:dunstify` to adopt [Dunst](https://github.com/drsh4dow/dunst), or `/skill:dunstify maintain` to check for drift. Both ship locally. Of the 53 shipped skills, the model sees 36 in its index. The other 17 set `disable-model-invocation: true` in `SKILL.md` and remain available on request. The [pstack workflows](docs/pstack/skills) link into `agent/skills/`. The [principles](docs/pstack/principles) and [playbooks](docs/pstack/playbooks) are files under `~/.pi/agent/pstack/`, not skills.

## What reaches the model

| System text | Primary                                        | Worker                                                    |
| ----------- | ---------------------------------------------- | --------------------------------------------------------- |
| Native Pi   | Personal `SYSTEM.md`, tool rules, skills index | Worker identity, shared routing, tool rules, skills index |
| agy         | Personal `SYSTEM.md`, agy tools, skills index  | Worker identity, shared routing, agy tools, skills index  |

Native Pi records the same prompt sections it sends. The index includes trusted project skills and omits skill bodies. Without `read` or `bash`, Pi omits the index. Shared routing covers triggers, principles and playbooks. Workers also get a read-only notice when applicable.

Workers get their assignment, not the parent's chat. Each assignment starts by pointing the worker to [worker.md](agent/worker.md). Before delegating, workers read the same [Subagents table](agent/SYSTEM.md#subagents) as the primary. The harness doesn't inject ambient project instructions or worker profile prose. Profile frontmatter sets read-only status and supplies defaults. Explicit model and thinking fields override those defaults.

Pi sends tool definitions separately. Claude subscriptions retain the provider's required Claude Code identity. Run `bun run prompts` to inspect `system-prompts.md` without calling a model. For agy, this captures only the harness hook, not agy's internal prompt.

The Skills panel tracks guide text in context, not compliance. `bun run usage` counts a native offer after a reply with prompt usage, or an agy offer with a matching session receipt. Unverified offers are unknown. See [guide routing](docs/guide-routing.md) for the acceptance matrix.

## Contributing

Read [AGENTS.md](AGENTS.md), [coding standards](CODING_STANDARDS.md) and the [glossary](GLOSSARY.md). Run `bun run check` before every push.

### Run guide routing scenarios

From the checkout root, list the slots and run a subset with the managed `pi`:

```sh
python3 -B devtools/guide-routing/run.py --list
python3 -B devtools/guide-routing/run.py --model astra --out "$(mktemp -d)/results" A1 B2
```

The runner uses `git archive HEAD`, not uncommitted changes. Live calls spend provider quota. Each slot gets a disposable home and project, not an OS sandbox. Keep the results private and use a fresh output path for each batch. A nonzero exit can mean a failed check, an interrupted session or an `inspect` verdict. For `inspect`, check the calls, reply and file changes in `evidence.json` against the matrix. P3 needs an `agy` sign-in available in isolation. Never point a trial at your live runtime directory.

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
