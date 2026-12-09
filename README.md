# pi-harness

**Agents that plan with you, work while you're away, and show every step.**

pi-harness is a config folder for the [pi](https://github.com/earendil-works/pi) coding agent, plus panels for the [Herdr](https://herdr.dev/) terminal app. You say what you want in plain words. The agent picks a workflow, agrees the plan with you, builds it with helper agents, and proves it works before it calls the job done.

> [!WARNING]
> This repo is my personal agent setup, tested only on Linux. I do not guarantee compatibility with other systems or non-breaking changes. You can fork it, study it, or adapt it to your preferences.

![A finished run in Herdr. On the left, the agent's report names the steps it skipped and the rules that changed its decisions. On the right, the Trace panel shows every step of its workflow, checked or skipped with a reason.](docs/media/hero.png)

- **Proof, not claims.** Done means a run: the tests, the app driven like a user, and a review by a model from another vendor.
- **You keep the big calls.** It works alone when you tell it to, but force-pushes, deploys, deletions and messages to people always wait for you.
- **The right guide before the act.** The first commit, pull request, TypeScript or test edit, or fan-out to three leaves in a session waits once, until the agent has read the guides written for it.
- **Leads don't type the code.** The main agent and each slice's owner plan, brief and judge. The harness refuses their edits outside their own notes, so helper agents do every hands-on edit.
- **Nothing lost.** Each task keeps its checklist, decisions and open questions on disk, so a new session picks up where the last one stopped.

## Install

You need Linux, because helper agents run in systemd user slices, plus [Herdr](https://herdr.dev/), [bun](https://bun.sh/) and pi:

```bash
bun add -g @earendil-works/pi-coding-agent
```

pi keeps its own config in `~/.pi`. If you already have one, move it aside with `mv ~/.pi ~/.pi.bak`. Then:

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

## Work with it

### Start with a plan

```text
Add rate limiting to POST /links. Sharpen the premise and propose a plan.
```

The agent restates your goal, suggests what an expert would add, and lists the calls that are yours, each with its pick. Answer by number: `1. agree. 2. drop it.`

### Let it run

```text
1. agree. 2. agree. Run autonomously until done, and dogfood it.
```

"Dogfood it" means use the result like a real user would. The agent works in its own git worktree, hands parts to helper agents, checks each part, and opens one pull request for you. A question only you can answer becomes a card in the Actions panel, and the agent carries on with its best guess. Come back and ask "what is waiting on me?".

### Review through pull requests

```text
Open a PR against main and babysit it.
```

"Babysit" means it fixes failing CI, merge conflicts and review comments until the PR is ready. Approve it, and the agent merges it, but only after a separate reviewer passes the exact commit.

### Hand off to a fresh session

Say "pause so a fresh session can resume". The agent writes a resume note into `STATE.md` in the work's state folder. In the new session, say "Continue the work described in `<path>`."

### Make it explain itself

`/skill:wait-what` restates the last reply in plain words, with a little context. `/skill:unslop` rewrites any text so it stops reading like a machine wrote it.

## What you see

### Every helper agent, and what it read

![The Agents list nests two helper agents under the main one. The Skills panel lists what each one read.](docs/media/skills.png)

Each helper agent, dev server and test run gets its own terminal, listed under the agent that started it. Click one to watch it work. The Skills panel shows which workflows and rules each agent loaded, in the order it read them.

### The checklist and the decision trail

The Trace panel, in the screenshot at the top, lists the steps of each workflow the agent follows. It marks the current step, checks each one off, and shows why a step was skipped. Below the steps, each decision the agent made shows its reason and its evidence.

### What waits on you

![The Actions panel shows one card: the call, the agent's pick, what it changes, and what you could say instead.](docs/media/actions.png)

Each card is one bullet under `## Waiting on you` in the work's `STATE.md`, titled with its bold lead. The badge on the Actions button counts the cards.

### Commands

- The status bar shows what the tab spent at API list prices, helper agents included. Hover it for each one's share.
- `/fork` and `/clone` copy the session into a new tab, and the original keeps running.
- `/usage` shows each account's usage, and `/account <name>` moves the session to another account.

## Ask for anything

| Say                                                           | What happens                                                                  |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| "Fix this bug: splitCents(100, 3) loses a cent"               | Reproduces it, finds the cause, and adds a test that fails before the fix     |
| "Add CSV export to the invoices page"                         | Designs the change, hands the build to helper agents, and verifies it         |
| "How does the retry queue work?"                              | Answers from the code with citations, and changes nothing                     |
| "Why does checkout retry three times?"                        | Answers from git history and the other evidence it can reach                  |
| "Review PR #123"                                              | Ranks each finding from Critical to Nit                                       |
| "Interrogate PR #123"                                         | Agents on several models try to break it, and only findings they prove remain |
| "Try both layouts and pick one"                               | Builds a throwaway sketch of each and lets the result decide                  |
| "/skill:grill-with-docs I want to add team billing"           | Interviews you, and updates the glossary as terms settle                      |
| "Build tickets #43 to #47. I'm going to bed, run until done." | Drives the tickets to pull requests without stopping                          |
| "Catch me up"                                                 | What changed since your last message, and every call that waits on you        |

For a small change, just say it: "rename `fetchUser` to `loadUser`".

## Run the main agent on Antigravity CLI

pi runs Google's Antigravity CLI, `agy`, as the main agent when you pick one of its models in `/model`. pi starts `agy acp`, the Agent Client Protocol server of `agy`, and shows its text, thinking, tool calls and diffs in pi's own transcript. `agy` runs its own loop and tools on your Google account. It reads the same prompt and guides as pi, under the same guards. The npm package `pi-antigravity-acp` does the ACP work, with the patch in `patches/`. This setup targets `agy` 1.5.25, signed in to a Google AI Ultra account, on `gemini-4-neon` at `xhigh`.

### Install agy

1. Install `agy` on your `PATH`, and check that `agy --version` prints the version.
2. Run `agy` and choose **Google OAuth** to sign in through your browser. Once you are signed in, `agy usage --json` prints `"status":"SUCCESS"`.
3. Turn off training on your data, as the next section shows.

Before pi starts `agy`, it builds the hook bundle `agent/build/cmd/agy-hook.js` and writes the following into the config that `agy` itself reads, under `~/.gemini`:

- The `pi-harness` plugin, in `~/.gemini/config/plugins/pi-harness/`. The plugin holds `plugin.json`, `hooks.json`, and the `pi-root`, `pi-leaf` and `pi-read-only` agents. The hooks point at `agent/bin/agy-hook` in this checkout.
- The key `"toolPermission": "always-proceed"`, in `~/.gemini/antigravity-cli/settings.json`. With that key, `agy` asks for no permissions. pi keeps every other key in the file.

pi refuses to start `agy` while `settings.json` holds anything other than a JSON object, and names the file. Fix or delete the file and send your message again. pi's `delegate` tool and `ow-spawn` write the plugin and the key the same way before each agy helper agent.

`agy` reads that config in every session, so every `agy` session on this machine runs under the harness, and no launcher or environment variable turns the harness on. A session you start by typing `agy` in a shell still runs the default agent of `agy`, not `pi-root`, because no `agy` setting picks the main agent.

`agy` loads its global rule files, such as `~/.gemini/GEMINI.md`, into every session, on top of the harness prompt. So pi refuses to start `agy` while one holds text, as the main agent or as a helper agent, and names each such file with its size in bytes. A missing file, an empty or whitespace-only file, or a link to `/dev/null` passes. For the main agent, the refusal is a notice in pi. Empty the file and send your message again.

### Turn off training on your data

Section 5 of the [Antigravity terms](https://antigravity.google/terms/) says Google uses your interactions to improve its products and machine-learning models, and that Google employees and contractors may read them. To turn this off, type `/config` in `agy` and set **Enable Telemetry** to off. The [Antigravity settings docs](https://antigravity.google/docs/settings/) say that `agy` saves this choice with your account, not in `settings.json`, and that business accounts always have it off. With telemetry off, Google still uses your data to run the service. To delete the interactions Google already holds, email antigravity-support@google.com.

### Pick an agy model in pi

1. Open pi in a Herdr terminal, in the repo you want to work on.
2. Type `/model` and pick `antigravity/gemini-4-neon`. Once pi first connects to `agy`, the list also holds every other model `agy` reports.
3. Press Shift+Tab until the thinking level reads `xhigh`.

The tracked `agent/settings.json` sets `antigravity/gemini-4-neon` to `xhigh` in `modelThinkingLevels` and lists it in `enabledModels`. If you replace that file with your own, copy both entries. `/model` shows only the models on an `enabledModels` list. With the `modelThinkingLevels` entry, a `/model` switch to `gemini-4-neon` from another model runs at `xhigh`, and `pi -c` restores it.

You can start pi on the model with `pi --model antigravity/gemini-4-neon:xhigh`.

Your first message to an agy model starts `agy acp --agent pi-root --add-dir ${XDG_CACHE_HOME:-~/.cache}/pi-agent/agy/skill-mask` in the current folder. An `/agy mode`, `/agy login`, `/agy logout` or `/agy sessions` command starts it too, under any model. The added folder keeps the skills in `~/.agents/skills` out of every agy prompt, as pi keeps them out of its own. That `agy` process gets pi's own environment without its `PI_OWNED_WORK_*` variables, plus `PI_OWNED_WORK_ROLE=root`, `PI_OWNED_WORK_SOCK` while the control socket is open, and `agent/bin` first on `PATH`, because no `agy` setting can set `PATH`.

`run_command` in `agy` runs with the `bin` folder of `agy` first on `PATH`, followed by the `PATH` of the process that started `agy`. So `git` and `gh` in `run_command` run the harness shims in `agent/bin`, with their push guard and merge gate.

When the session starts, the plugin's `SessionStart` hook runs `agent/bin/agy-prompt` of this checkout by its full path, and adds the root prompt it prints to the conversation. Its `PreToolUse` hook is the gate, so the main agent hands every edit in the repo to a helper agent.

pi sends `agy` your messages. pi's `/compact` and automatic compaction do nothing on an agy model, because `agy` keeps its own context. A pi session that never picks an agy model and runs none of those `/agy` commands starts no `agy` and installs no plugin.

### How the agy main agent starts work

An agy session has none of pi's `watch`, `serve`, `delegate`, `group`, `cancel` and `wait` tools, so the main agent runs `agent/bin/ow` in their place. `ow --help` lists its subcommands. Each one sends one tool call to the control socket that pi's owned work opens while the main session runs, and prints the reply as JSON. When the socket does not open, pi shows a warning with its path and the reason, and starts `agy` without `PI_OWNED_WORK_SOCK`, so the main agent starts helper agents with `ow-spawn` as below.

Each subcommand's work joins the same ledger as the work of pi's own tools, with its pane in Herdr's agents list.

The main agent starts work with `ow` and ends its turn. pi wakes it with each result in a new turn, and you can talk to it meanwhile. `ow wait` blocks until a job is ready, but it hands over no result. `agy` moves a command that runs longer than about 10 seconds to the background, so a result that `ow wait` handed over could land in output no one reads.

`ow` runs only inside pi.

### How agy outside pi starts helper agents

An `agy` you start in a shell has no control socket. Its prompt tells it to start each helper agent with `agent/bin/ow-spawn`, in an hc terminal of its own. `ow-spawn --help` prints the `hc run` line that starts it, starts nothing and exits 0. Each flag is the kebab-case name of a pi `delegate` tool parameter, with the same meaning and checks. `ow-spawn` has no flag for `continues`, so it cannot rerun a finished helper agent.

That session then works in this order:

1. It runs that `hc run` line, since `ow-spawn` runs only inside a terminal that `hc run --name` started.
2. It waits with `hc wait --children all --timeout <seconds>`. A reply with `"reason":"timeout"` means a helper agent still runs, so it waits again. The timeout only sets how long one `hc wait` lasts, so a helper agent has no time limit.
3. It reads each result with `hc read <name> | grep "^ow-spawn:"`. The helper agent's own output fills the rest of the terminal, so this prints only the lines `ow-spawn` writes.

`ow-spawn` labels its terminal for Herdr's agents list, and runs the helper agent in that terminal, inside a systemd user slice. An agy helper agent's `agy` log sits beside its session file as `<session>.agy.log`. When the helper agent exits, `ow-spawn` prints one of these last lines:

```text
ow-spawn: answered answer=<answer file>
ow-spawn: errored
```

It exits 0 for `answered`, and 1 for `errored`, with the reason on the line above.

When `ow-spawn` cannot start the helper agent, it prints `ow-spawn: not started: <reason>` as its last line and exits 1. On a bad or repeated flag, it also prints the usage line.

With `--reviews <pr>`, the helper agent ends its answer with a `VERDICT:` line. `ow-spawn` records that verdict for the PR's head commit in `~/.local/state/pi-agent/verdicts/` and adds ` verdict=<pass|pass+notes|fail|incomplete> <verdict file>` to the `answered` line. When `ow-spawn` cannot write the verdict file, it prints the reason above, ends the `answered` line with ` verdict=unrecorded`, and exits 1.

### Known limits

- `agy` has no hook that runs before it compacts a conversation, so an agy session gets no harness compaction summary.
- `agy` lets a tool call through when its `PreToolUse` hook exits non-zero, prints bad JSON or nothing, or times out. The harness hook prints an explicit deny when its own code fails. A read-only agy helper agent and an agy reviewer run as the `pi-read-only` agent, which has no `write_file` and no `edit_file` tool, though its `run_command` can still write. The main agent has both tools, so nothing blocks its writes in the repo when the hook never answers.
- A failing `SessionStart` hook does not stop the session. The session runs without the harness prompt. `ow-spawn` runs `agy-prompt` before each agy helper agent and refuses to start one when it fails, but pi does not check it before the main agent starts.
- When you switch to an agy model in the middle of a pi session, pi sends `agy` the earlier visible conversation as one block of context, cut to 24,000 characters.
- A pi model you switch to after an agy model reads each agy tool output cut to its first 2,000 characters, with a line that gives the full length. The transcript row shows up to 20,000.
- A hook deny fails only the denied tool call, with `tool call denied by pre-tool hook: ...`, and the turn goes on. A turn that `agy` fails reads as `stopReason: "error"`, or as an answer with no text.
- An `agy` you start yourself in a shell runs the harness `git` and `gh` shims only when the `PATH` of your shell holds `agent/bin`. Otherwise it runs the real `git` and `gh`, with no push guard and no merge gate.
- Each agy helper agent waits on `agy usage --json` before it starts. It waits on the plugin install too when the installed plugin differs from the one pi writes.
- A helper agent that `ow-spawn` starts runs with `PI_PROGRAM_STATUS=0`, so it reports no working or idle status to `hc`. `hc wait --children all` counts it as working until it exits.
- Two launches that install the plugin at the same moment are untested.
- Section 6 of the [Antigravity terms](https://antigravity.google/terms/) forbids using Antigravity OAuth tokens outside the Antigravity runtime, modifying or bypassing that runtime, and using it as a raw model proxy for another agent loop. The harness runs unmodified `agy` through its ACP server, flags, settings file, custom agents, plugins and hooks. It reads no `agy` token, and pi never sends its own system prompt, tools or compaction prompts to `agy`.

## Coming from pi-setup

pi-harness took over the pi-setup repo with a new history. pi-setup's last commit lives on as the `v1` branch and the `v1-final` tag. A fork of pi-setup is unaffected.

- **Stay on pi-setup.** In `~/.pi`, run `git remote set-branches --add origin v1 && git fetch origin && git branch -u origin/v1 main` before you pull again. Your checkout and your commits stay as they are, and later pulls on `main` follow `v1`.
- **Switch to pi-harness.** Quit pi, move the old folder aside with `mv -T ~/.pi ~/.pi-setup`, then follow Install. After the clone, keep your logins and history with `cp -r ~/.pi-setup/agent/{auth.json,sessions} ~/.pi/agent/`. To keep your old settings in place of the tracked `agent/settings.json`, copy `~/.pi-setup/agent/settings.json` too. pi-setup ran pi through mise links into the old folder, so delete them with `rm ~/.config/mise/conf.d/pi-setup-*` and install pi again.

`mv -T` stops when `~/.pi-setup` already holds files. Pick another name and use it in the copy commands too. If a pull already moved `~/.pi` to pi-harness, `git reflog` shows the commit it left.

## Inside the repo

- `agent/playbooks/` holds the workflows, one per kind of work.
- `agent/skills/` holds the skills, and `agent/principles/` the hard rules.
- `agent/SYSTEM.md` and `agent/roles/` make up the system prompt.
- `agent/extensions/`, `agent/bin/` and `src/` hold the TypeScript extensions and commands.
- `herdr/mods/` holds the Herdr panels, and `herdr/layouts/` the layout that places them.
- `GLOSSARY.md` defines the terms, and `CODING_STANDARDS.md` holds the rules for working on this repo.
