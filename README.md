# pi-harness

**A coding agent that works directly and brings in help when useful.**

pi-harness is a config folder for the [pi](https://github.com/earendil-works/pi) coding agent, plus panels for the [Herdr](https://herdr.dev/) terminal app. The primary agent can edit, check and commit changes itself. It can also ask workers for independent reviews or split up a larger project.

> [!WARNING]
> This repo is my personal agent setup, tested only on Linux. I do not guarantee compatibility with other systems or non-breaking changes.
>
> Review [agent/SYSTEM.md](agent/SYSTEM.md) before you run it. This configuration authorizes the primary to use available credentials for necessary read-only production investigations on assigned tasks. Remove that permission if it isn't yours to give. Production changes need explicit authorization in the current session.

![A finished run in Herdr. On the left, the agent's report. On the right, the Trace panel with the work's progress.](docs/media/hero.png)

- **Direct work.** Astra is the default primary. Workers share its engineering preferences and get their own assignment and project instructions, not the parent's chat.
- **Independent judgment.** Use `astra` for general engineering, `neon` for deletion and optimization, or `opus` for a fresh review. Choose thinking separately.
- **Publication.** Workers commit locally. The primary can open a PR and carry out an authorized merge without a second prompt.
- **Long projects.** The primary keeps what you agreed and where the work stands in a state folder outside the repo. Follow it in Herdr's Trace and Actions panels.
- **Optional skills.** Skills are tools, not required steps. Name one with `/skill:<name>`, or ask for council when a design deserves independent views.

## Install

You need Linux, because helper agents run in systemd user slices, plus [Herdr](https://herdr.dev/), [bun](https://bun.sh/) and pi:

```bash
bun add -g @earendil-works/pi-coding-agent
```

For the `neon` alias, install the Antigravity CLI (`agy`) on your `PATH`. The harness runs Gemini 4 Neon through agy and checks usage before starting a worker.

If you already have a `~/.pi`, move it aside with `mv ~/.pi ~/.pi.bak`. Then:

```bash
git clone https://github.com/drsh4dow/pi-harness.git ~/.pi
cd ~/.pi && bun install
mkdir -p ~/.config/herdr-app/mods ~/.config/herdr-app/layouts
ln -s ~/.pi/herdr/mods/ow-{skills,work,tabs,status} ~/.config/herdr-app/mods/
cp ~/.pi/herdr/layouts/pi-harness.json ~/.config/herdr-app/layouts/
herdr-app do layout.switch --name pi-harness  # with Herdr open
```

Open a tab in Herdr, run `pi`, and type `/login` once to connect a subscription or an API key.

Herdr doesn't reload a linked panel when its files change. After a `git pull` that changes one, relink it: `cd ~/.config/herdr-app/mods && ln -s ~/.pi/herdr/mods/<mod> .<mod>.new && mv -T .<mod>.new <mod>`.

### Design with Dunst

Pi ships [Dunst](https://github.com/drsh4dow/dunst) for everyday design, implementation and review, including in projects that haven't adopted Dunst. Ask a design question or use `/skill:dunst` to request it explicitly. Use `/skill:dunstify` to create or migrate a repo. For a repo that already follows Dunst, use `/skill:dunstify maintain` to check for drift or review upstream changes. Both skills load from this checkout, with no setup, network fetch or global skills directory.

## Work with it

### Start with a plan

```text
Add rate limiting to POST /links. Sharpen the premise and propose a plan.
```

The agent can challenge the premise, and it brings you the product choices that are yours, each with its recommendation.

### Let it run

```text
1. agree. 2. agree. Run autonomously until done, and dogfood it.
```

"Dogfood it" means use the result like a real user would. Agents are instructed to leave your checkout untouched unless you ask them to work in place. They create or reuse a Git worktree for the task, with a separate worktree for each concurrent writer. Read-only tasks need no worktree. Agents commit working increments with their tests. The primary checks the results and prepares a pull request in repos that use them.

For substantive changes, a fresh Neon worker looks for ways to simplify the combined diff before the PR opens. A fresh, read-only Opus worker then challenges the final diff against the requirements, including any performance claims. The primary verifies findings, fixes confirmed issues in scope and reruns affected checks before reporting readiness. Local-only work gets the same passes. For trivial changes the primary does both in one diff check. Permission to keep working doesn't authorize a merge or deployment.

### Review through pull requests

```text
Open a PR against main and see it through.
```

The primary opens a focused PR and monitors it, addressing failing CI, merge conflicts and review comments until the PR is ready. If you authorize a merge, the primary can run `gh pr merge` without a second prompt from pi. The harness passes the arguments through unchanged. GitHub still enforces its repository rules.

### Hand off to a fresh session

For long work, the primary selects a state folder under `~/.local/state/pi-agent/<project>/<work>/` with `select_work`, or `ow select_work` on an ACP root. Its `STATE.md` keeps `## Agreement`, what you settled and amended, apart from `## Progress`, where the work stands. In a new session, say "Continue the work in `<project>/<work>`." The primary selects it again in resume mode and rereads `STATE.md` before it reports or acts.

### Make it explain itself

`/skill:wait-what` restates the last reply in plain words. `/skill:unslop` rewrites any text so it stops reading like a machine wrote it.

## What you see

### Every helper agent, and what it read

![The Agents list nests two helper agents under the main one. The Skills panel lists what each one read.](docs/media/skills.png)

Each helper agent, dev server and test run gets its own terminal, listed under the agent that started it. Click one to watch it work. The Skills panel shows which skills each agent loaded, in the order it read them. Sessions from before the guide retirement also show the principles and playbooks they loaded.

### Progress and the decision trail

The Trace panel, in the screenshot at the top, shows `## Progress` from the work's `STATE.md`. When the work keeps a `decisions.tsv`, each decision shows below with its reason and evidence.

### What waits on you

![The Actions panel shows one card: the call, the agent's pick, what it changes, and what you could say instead.](docs/media/actions.png)

Each card is one bullet under `### Waiting on you` in the `## Progress` section of the work's `STATE.md`, titled with its bold lead or its first line. The badge on the Actions button counts the cards.

### Commands

- The status bar shows what the tab spent, helper agents included: models at API list prices, Exa at what it billed. Hover it for each one's share.
- `/fork` and `/clone` copy the session into a new tab, and the original keeps running.
- `/usage` shows each account's usage, and `/account <name>` moves the session to another account.

## Ask for anything

| Say                                                           | What happens                                                                |
| ------------------------------------------------------------- | --------------------------------------------------------------------------- |
| "Fix this bug: splitCents(100, 3) loses a cent"               | Fixes it and runs a check that tells the broken behavior from the fixed one |
| "Add CSV export to the invoices page"                         | Builds it, and splits it among workers only when that helps                 |
| "How does the retry queue work?"                              | Answers from the code, and changes nothing                                  |
| "Why does checkout retry three times?"                        | Answers from git history and the other evidence it can reach                |
| "Review PR #123"                                              | Reports what it finds, or that it found nothing                             |
| "/skill:council Should export be CSV or a report link?"       | Fresh astra, neon and opus workers answer alone, then the primary decides   |
| "/skill:grill-with-docs I want to add team billing"           | Interviews you, and updates the glossary as terms settle                    |
| "Build tickets #43 to #47. I'm going to bed, run until done." | Drives the tickets to pull requests, and merges none without you            |
| "Catch me up"                                                 | What changed since your last message, and every call that waits on you      |

For a small change, just say it: "rename `fetchUser` to `loadUser`".

## Coming from pi-setup

pi-harness took over the pi-setup repo with a new history. pi-setup's last commit lives on as the `v1` branch and the `v1-final` tag. A fork of pi-setup is unaffected.

- **Stay on pi-setup.** In `~/.pi`, run `git remote set-branches --add origin v1 && git fetch origin && git branch -u origin/v1 main` before you pull again. Your checkout and your commits stay as they are, and later pulls on `main` follow `v1`.
- **Switch to pi-harness.** Quit pi, move the old folder aside with `mv -T ~/.pi ~/.pi-setup`, then follow Install. After the clone, keep your logins and history with `cp -r ~/.pi-setup/agent/{auth.json,sessions} ~/.pi/agent/`. To keep your old settings in place of the tracked `agent/settings.json`, copy `~/.pi-setup/agent/settings.json` too. pi-setup ran pi through mise links into the old folder, so delete them with `rm ~/.config/mise/conf.d/pi-setup-*` and install pi again.

`mv -T` stops when `~/.pi-setup` already holds files. Pick another name and use it in the copy commands too. If a pull already moved `~/.pi` to pi-harness, `git reflog` shows the commit it left.

## Inside the repo

- `agent/skills/` holds optional skills.
- `agent/SYSTEM.md` supplies shared instructions. `agent/instructions/` holds optional worker profiles.
- `agent/extensions/`, `agent/bin/` and `src/` hold the TypeScript extensions and commands.
- `herdr/mods/` holds the Herdr panels, and `herdr/layouts/` the layout that places them.
- `GLOSSARY.md` defines the terms, and `CODING_STANDARDS.md` holds the rules for working on this repo.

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
