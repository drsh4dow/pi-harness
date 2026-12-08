# Runtime driver

A scenario proves one fact about the pi that agents run on. It runs the real `pi` on your PATH (never this checkout's
dev copy) on this worktree's own `agent/` folder, with your credentials, and with scratch HOME, agent, session and state
folders and a private terminal core, in a systemd user service of its own. Your sessions and state folders are
read-only to every process of the run, so a write there fails inside the run. It costs real model calls, so nothing
runs it for you.

## Run one

```sh
bun src/features/claude-accounts/failover.scenario.ts
```

```
scenario failover
run /tmp/pi-driver/failover-20260514-101010-4242
pi 1.8.0 /home/u/.bun/bin/pi
agent /home/u/.pi-worktrees/harness-12-driver/agent
  8 s  prompt settled
  8 s  found the root's model changes
["ultra-a 1778753410585 429","ultra-b 1778753412603 429","ultra-a 1778753417010 200"]
pass failover in 8 s
evidence /tmp/pi-driver/failover-20260514-101010-4242
```

This one points both Claude accounts at a scripted model, so it spends no model calls.

| Exit | Meaning                                                                                                                                                                                                                                                                             |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | Every check passed.                                                                                                                                                                                                                                                                 |
| 1    | The scenario failed: a `check`, a `waitFor` that timed out, a prompt that never settled, or the root pi dying. The line before `evidence` says which, as `fail <name>: <claim>`.                                                                                                    |
| 2    | The driver could not build the run (`systemd-run --user` cannot start a service, no `pi` on PATH, the terminal core never came up, the root pi never answered or does not run on what the scenario set), or the run wrote under your folders. Nothing about the harness was tested. |
| 130  | You pressed Ctrl-C.                                                                                                                                                                                                                                                                 |

Every outcome stops the root pi, its delegates and the run's terminal core, and keeps the run folder as evidence:
`report.txt` (everything printed), `sessions/` (the root's and every delegate's session file), `probe/` (what each pi
loaded and the payloads it built), `root.in.jsonl` and `root.out.jsonl` (every RPC record sent and received), `root.stderr`, `core.log`,
and `home/` (the scratch HOME, including any state folder an agent made). The link to your `auth.json` is removed.
While it exists, a pi that refreshes an OAuth token rewrites your real `auth.json` through it, in place, so a run
killed during that write can leave the file empty.

`bun <file>` starts the driver again as the main process of a transient systemd user service, with its stdin a pipe
from the `bun` you started. Ctrl-C, SIGTERM or `kill -9` of that `bun` closes the pipe, and the driver ends the run
as if interrupted, with the same cleanup. Once the driver in the service exits, however it exits, systemd kills every
process left in the service. Delegates run in owned-work's own systemd scopes, which owned-work stops when the root pi
exits. The run's `XDG_RUNTIME_DIR` is its own, with only a link to your `systemd/` in it, so an `hc` in the run that
starts or restarts a core starts it as its own child, inside the run, not as a systemd service. The only signals the
driver sends come from Effect's spawner, when the scope of a command the driver started closes while that command still
runs, as when a run ends or a command times out: SIGTERM, then SIGKILL after a grace period, to that command, which is
a direct child of the driver, and to the process group it leads if it leads one. The spawner may signal a child that has
exited but that it has not yet waited for. Until that wait the child keeps its pid, so no other process can hold that
pid or lead that group.

With `PI_DRIVER_SERVICE=1` already set, `bun <file>` plays the run in the process you started, with no service of its
own. That is how a run stays inside a network namespace that only you made, where loopback is the whole network, as
a scenario that sets `offline: true` needs:

```sh
unshare -rn sh -c 'ip link set lo up && PI_DRIVER_SERVICE=1 bun <file>.scenario.ts'
```

A scenario that sets `offline: true` fails before pi starts when its process sees a network interface besides
loopback. A service always does, so a run that misses the namespace, or misspells `PI_DRIVER_SERVICE`, stops at once
instead of reaching what listens on the host's loopback.

A run whose driver in the service dies outright, by `kill -9` of that process or `systemctl --user stop` of its
unit, leaves no process, but two things on disk: the run folder, with the link `home/.pi/agent/auth.json` to your
`auth.json`, and the run's runtime folder `$TMPDIR/pi-driver/pi-driver-<pid>-<tag>`, which holds a dead socket and a
link to your `systemd/`. Both are safe to delete: removing a link leaves what it points to as it is.

Isolation is by construction. Every pi of the run starts through the run's `pi` wrapper, which refuses to start in
any working folder outside the run folder, so every folder pi names for its working folder holds the run's id. After
every run, the driver exits 2 naming each folder the wrapper refused. The run's service mounts your
`~/.pi/agent/sessions/` and `~/.local/state/` read-only, so a process of the run, a delegate included, that writes
there by absolute path gets a read-only error, and the run goes on. Your `auth.json` and the rest of `~/.pi/agent/`
stay writable. A folder that does not exist when the run starts is left unmounted, so a fresh home still runs, and the
run could create it. For that case a tripwire exits 2 after the run, listing each name under those two folders that
holds the run's id or its core's session. It looks only under a folder the service did not mount, so under both with
`PI_DRIVER_SERVICE=1`, where no service of the run's own mounts them. It is not a sandbox: a hostile process, such as one that starts a
`systemd-run --user` service of its own outside the run's, is out of its scope.

## Run them all

```sh
bun devtools/driver/run-all.ts            # the fast scenarios
bun devtools/driver/run-all.ts --live     # and the live ones
bun devtools/driver/run-all.ts failover   # only the scenarios named
```

It starts each scenario with `bun <file>`, all at once, so each runs in its own service. It prints one line per
scenario as it ends: `pass`, `fail`, `broken` or `interrupted` from its exit code, its name, its wall time and its
evidence folder. Each scenario's full output goes to a log under the folder it names on its first line, and a
scenario that did not pass prints its log's path. It exits 0 when every scenario passed, and 1 otherwise, a name that
matches no scenario included.

`devtools/driver/scenarios.ts` lists every scenario as fast or live, and a test fails when a scenario is missing from it.
A fast scenario talks to a local scripted model, so it spends no model calls. A live one needs a real model, as
compaction and the merge gate do, so it runs only with `--live`, which a name needs too.

## Write one

A scenario is a file named `<fact>.scenario.ts` beside the code whose runtime behavior it proves. It calls `scenario`
once. The lint lets nothing import a scenario, so `bun test` can never run one.

```ts
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import { scenario } from "#devtools/driver/index.ts";

scenario({
	model: "ultra-a/claude-fable-5-2",
	play: (run) =>
		Effect.gen(function* () {
			const reply = yield* run.root.prompt("Reply with the single word ok.");

			yield* run.check(Option.contains(reply, "ok"), "the root replies ok");
		}),
});
```

The run's name is the file name without `.scenario.ts`.

### What a run gives you

- `run.root.prompt(message, within?)` sends a prompt to the root and waits until pi settles: no retries, compaction
  or queued messages left. It returns the root's last assistant text, or none, as when pi aborted the run. A wake from a delegate arrives later as
  a turn of its own, so wait for it with `waitFor`. Default `within` is 10 minutes. A message is a string, or
  `{ text, images }` with pi's `{ type: "image", data, mimeType }` images, as a pasted screenshot arrives.
- `run.root.steer(message)` queues a steering message while pi runs, as typing during a run does: pi delivers it
  after the current tool calls, before its next model call. It fails when pi is idle, so send it while a prompt runs.
- `run.root.compact` runs pi's manual compaction, as `/compact` does, and returns once pi answers. It fails when pi
  rejects it, as when there is nothing to compact.
- `run.root.newSession` starts a fresh session, as `/new` does, and `run.root.switchSession(file)` loads a session
  file, as `/resume` does. Each returns once pi has switched, and fails when an extension cancels the switch. The
  run's `sessions.root` stays the first session's file, so read it before you switch to come back to it.
- `run.root.stderr` is the root pi's stderr so far.
- `run.waitFor(what, within, find)` reads the root's and every delegate's session whenever a file under the run's
  `sessions/` or `probe/` changes, and at least every 250 ms, until `find` returns `Option.some(value)`. It returns
  the value. It fails with `timed out after <within> waiting for <what>`, and fails at once if the root pi exits.
  Use it for every read: pi writes session files as it goes.
- `run.exec(["hc", "ls"])` runs a command with the run's environment: the run's terminal core, scratch HOME and agent
  folder, and the same `pi`. It runs in the root's project folder, inside the run folder. It returns
  `{ code, output }`. Never spawn a process yourself; it would reach your own terminal core and folders. A `pi` that
  `run.exec` or a delegate starts outside the run folder does not start, and the run exits 2.
- A scratch repository is the root's project folder: `run.exec(["git", "init", "-q"])` makes it one, named with the
  run's id. Keep every other repository and worktree inside it, as in `run.exec(["git", "init", "-q", "--bare",
  "origin.git"])` for a remote, so every pi that works in them starts inside the run folder.
- `run.say(value)` prints a line to the output and `report.txt`. A string prints as is, any other JSON value as one
  line of JSON.
- `run.pi` is `{ version, path }` of the pi every agent in the run executes. `run.agentDir` is the worktree's
  `agent/`. `run.home` is the scratch HOME: an agent's `~/.local/state/pi-agent/<project>/<work>` is
  `${run.home}/.local/state/pi-agent/<project>/<work>`.
- `run.check(condition, claim)` fails the scenario with `claim` when `condition` is false. Write the claim as the
  fact you expect, with the value you saw, as in `` `the leaf settled done (it settled ${status})` ``.
- `run.spawn({ name, providers })` starts another fresh pi on the scenario's model, in a scope, for a scenario that
  needs many clean sessions. It gets its own project, session and agent folders under `<run>/pis/<name>`, and
  `providers` replaces the run's `models` entries of those names, so each pi can talk to its own mock endpoints. It
  shares the run's HOME and terminal core. It returns a `Root` plus its `project` folder and `session`, and prints no
  progress.
- `play` may also use Effect's `FileSystem` and `Path`. It gets no process spawner, so `run.exec` is the only way to
  start a command.

A session is `{ id, file, entries, loaded, requests }`. `entries` are pi's `SessionEntry` values, header left out.
`sessions.root` is the root's; `sessions.delegates` holds every delegate's at any depth, oldest first. Decode the
entries you assert on with a `Schema` whose literals come from the feature that writes them, such as `entryKind` from
`src/features/owned-work/recorded.ts`, so a change to the shape breaks the scenario at compile time or as a timeout that
names it.

The other two fields come from a probe extension the run's `pi` wrapper loads into every pi, delegates included:

- `loaded` is `Option<{ version, model, contextWindow, extensions, settings, modelsError, socket }>`: the running pi's
  own version, its `provider/id`, its context window after your overrides, the extension files that registered a tool
  or a command, links resolved, the settings it runs on, why it dropped `models.json` if it did, and the terminal core
  it starts delegates in. It is recorded at the session's start and again at each agent start, and the latest wins: an
  extension that registers its tools in its own `session_start` handler, such as owned-work, shows from the first
  prompt on.
- `requests` holds the text of every provider payload the session built, oldest first: every string in the payload,
  one per line. Search it with `includes`, as in a marker line of a brief or an owner rule. The probe loads first, so
  it records each payload before any other extension's `before_provider_request` handler, which may still change or
  drop text before it reaches the provider. A fact about what was sent after such a handler needs its own probe.

### Setup

The other keys of the object change the run's world before the root starts. Every pi in the run, delegates
included, sees them.

- `model` is the root's `provider/id`. It is required, so every scenario states what it spends.
- `settings` replaces top-level keys of the run's copy of your `settings.json`. The copy never holds your
  `packages`, `extensions`, `skills`, `prompts` or `themes`, so nothing of the live harness loads into a run. The
  driver accepts only `compaction` with the fields `enabled`, `reserveTokens` and `keepRecentTokens`, the ones it can
  read back from the running pi, nested as in `settings: { compaction: { enabled: false } }`, and `packages`, each a
  local package's absolute path, as `pi install <path>` writes it. It exits 2 on any other key or field, a dotted key
  such as `"compaction.enabled"` included: pi keeps a key it ignores without a word.
- `models` holds provider entries by name, as in `models.json`'s `providers` (fields in pi's
  `docs/models-configuration.md`, `modelOverrides` included). Each replaces your entry of that name in the run's copy
  of your `models.json`, or starts the file if you have none. pi in RPC mode drops a `models.json` it rejects
  without a word and runs on without your entries. A `contextWindow` anywhere in `models` exits 2: give the root's
  window as `contextWindow`, which the driver reads back.

- `files` is a function from the run's `{ home, project }` folders to JSON files the run writes under HOME before the
  root starts. Each key is a path under HOME, such as `.config/<tool>/config.json`, and each value
  is the JSON object the file holds. The driver writes each file owner-only, in owner-only folders.

- `rootEnv` sets variables in the root's environment after the driver's own, so it can set the XDG folders the driver
  drops, such as the `XDG_STATE_HOME` of a service started outside the run. Delegates inherit them.

- `contextWindow` forces compaction in a few turns. It gives the root's model a window of that many tokens and
  replaces your compaction settings, which may reserve more than the whole window, with a reserve of a quarter of it,
  so pi compacts once a session passes three quarters:

```ts
scenario({
	model: "ultra-a/claude-fable-5-2",
	contextWindow: 40_000,
	play: (run) => ...,
});
```

`src/features/compaction/compaction.scenario.ts` sets it, and its root compacts within 8 prompts of filler.

Before `play` runs, the driver reads what the root's pi runs on and exits 2, naming each miss, unless it runs the
`model`, the `contextWindow`, every `settings` field you set, an extension from each package you set, a `models.json`
pi kept, and the run's own terminal core.
Of the rest of `models`, it confirms only that pi kept the file, not that pi applies each field.

### Script the model

`scripted` from `#devtools/driver/index.ts` starts a model server on `127.0.0.1` that speaks Anthropic Messages. Point
`models` at it, and every pi of the run, delegates included, gets its turns from your script. The run makes no live
model call, and the same script plays the same turns.

```ts
import { scenario, scripted, Turn } from "#devtools/driver/index.ts";

const model = scripted({
	reply: ({ turn }) =>
		turn === 0
			? Turn.Tools({ calls: [{ name: "bash", input: { command: "echo scripted-ok" } }] })
			: Turn.Text({ text: "done" }),
});

scenario({
	env: process.env,
	model: "ultra-a/claude-fable-5-2",
	models: { "ultra-a": model.provider("ultra-a"), "ultra-b": model.provider("ultra-b") },
	play: (run) => ...,
});
```

- `scripted({ reply, usage })` calls `reply(asked)` once per request and answers with the `Turn` it returns. The
  server keeps no state. Each request carries the whole conversation, so pick the turn from `asked`. The root and its
  delegates ask at the same time, so match on what a request holds, never on the order requests arrive.
- `asked` has these fields:
   - `provider`: the `models` entry the request came through, such as `ultra-a`.
   - `model`: the model id pi asked for. The answer echoes it.
   - `agent`: `"leaf"` or `"owner"` when the system prompt holds that role file's first line, else `"root"`.
   - `task`: the text of the first user message, the root's prompt or a delegate's task message. Tell delegates apart
     by it.
   - `turn`: the number of assistant messages so far.
   - `last`: the text of the newest user message: a prompt, a wake, or the tool results of the last turn, joined by
     newlines.
   - `system`: the whole system prompt.
- A `Turn` is one of three kinds:
   - `Turn.Text({ text })` ends the turn with that text.
   - `Turn.Tools({ calls })` calls each `{ name, input }` in order. Use pi's tool names, such as `bash`, `read`, `delegate`
     and `wait`.
   - `Turn.Failure({ status, body, headers })` answers that status with a JSON body and headers, as a 429 with
     rate-limit headers. pi retries a 408, 409, 429 or 5xx three times over about 15 s, so use a 401 for an error that
     should fail at once.
- `usage` sets the tokens every answer reports, by default `{ input: 100, output: 5 }`. That keeps a cost above zero
  and keeps pi's cache warming off.
- `model.provider(name)` returns the `models` entry for `name`: a `baseUrl` with `name` as its path prefix, and
  `compat: { supportsMessageThreads: false }`. Message threads stay off, because with them on pi sends only the new
  messages after the first answer, with no system prompt to tell the agents apart.
- `model.asked()` returns every request so far, oldest first.
- A `reply` that throws answers 500 with its message, so a broken script shows in the session's error. A path other
  than `/<name>/v1/messages` answers 404.
- A script that starts a delegate names a spelled model, such as `ultra-a/claude-fable-5-2`, never an alias such as
  `mechanical`. For an alias, the root reads both accounts' quota from `api.anthropic.com` to pick one, and for
  ultra-b that read is a real model call.

### Examples

- `src/features/claude-accounts/failover.scenario.ts`: `models` points both Claude accounts at a scripted model that
  answers 429 until each account's reset, and the root moves to ultra-b and back to ultra-a.
- `src/features/compaction/compaction.scenario.ts`: `contextWindow` makes pi compact.
- `src/features/owned-work/levels.scenario.ts`: the root starts an owner, the owner starts a leaf, and the root wakes
  with the result.
