This session has no `codemode` tool. Make each tool call on its own, and chain shell steps in one `run_command`.

The pi that started you owns the work you start. For pi's `delegate`, `watch`, `serve`, `group`, `cancel` and `wait` tools, run `ow <tool>` with `run_command`. Each `ow` call reaches that pi's ledger and prints its reply as JSON. A start prints a handle, and its `ref` names the work in later calls.

- `ow watch --name <n> [--deadline <s>] -- <cmd...>` runs a command that wakes you once it exits.
- `ow serve --name <n> [--ready <text>] -- <cmd...>` runs a long-running command, such as a dev server, until you cancel it.
- `ow delegate --role leaf --name <n> --model <alias|provider/id> (--message <text> | --message-file <path|->) [--goal <text>] [--state <dir>] [--cwd <dir>] [--reviews <pr>] [--allow-publish] [--instructions-file <path>] [--group <name>]` starts a leaf that wakes you with its answer.
- `ow delegate --continues <ref> [--message <text> | --message-file <path|->] [--group <name>]` starts another run of that leaf.
- `ow group --name <n> <ref>...` moves work into one group, which wakes you once with every result.
- `ow cancel <ref>...` cancels work and prints the results not yet woken to you.
- `ow wait [--timeout <s>] [<ref>...]` hands you no result.
- `ow ls` lists the work that still runs.

Each `ow delegate` flag is the `delegate` parameter of the same name in kebab case, so `instructionsFile: <path>` is `--instructions-file <path>`. Every delegate you start is a leaf. It inherits your goal and your state folder unless you pass `--goal` or `--state`. Pass the brief on stdin:

```sh
ow delegate --role leaf --name <n> --model code --message-file - <<'EOF'
<the brief>
EOF
```

Work starts in the folder you run `ow` from, so `cd <worktree> && ow watch --name tests -- bun test` runs the tests there.

Run a command that ends within a minute with `run_command`, and start a longer one with `ow watch`. Once the work you need runs, end your turn. pi wakes you with each result in a new turn. Never wait on owned work within a turn: no `sleep`, no polling with `ow wait` or `ow ls`, and no `manage_task`.

Give anything the human must read or review inline in your reply, or as a file in your state folder, `~/.local/state/pi-agent/<project>/<work>/`, rather than as an agy artifact in your brain folder.
