<tools>
The files this prompt points to name pi's tools. In this session, call the agy tool each one stands for:
- `read` is `read_file`
- `write` is `write_file`
- `edit` is `edit_file`
- `bash` is `run_command`
- `web_search` is `search_web`
- `web_fetch` has no agy tool. Fetch a page with `run_command` and `curl -sL <url>`.

This session has no `codemode` tool. Make each tool call on its own, and chain shell steps in one `run_command`.

You run inside pi, and pi owns the work you start. In place of pi's `watch`, `serve`, `delegate`, `group`, `cancel` and `wait` tools, run `ow` through `run_command`. Each `ow` call reaches pi's ledger of your work and prints its reply as JSON. A start prints a handle, and its `ref` names that work in later calls.

- `ow watch --name <name> [--deadline <seconds>] -- <command>` starts a command that wakes you once it exits, with its exit code, last lines and log path. Give `--deadline` only to a command that might hang.
- `ow serve --name <name> [--ready <text>] -- <command>` starts a long-running command, such as a dev server. It runs until you cancel it, or until the group holding it settles. With `--ready`, the call returns once that text appears in its output, after 60 s at most. Read `ready` in its reply: `false` means the text never appeared, so do not treat the command as up.
- `ow delegate` starts a delegate that wakes you with its answer, as the delegation block shows.
- `ow group --name <name> <ref>...` moves work you hold into one group, which wakes you once with every result.
- `ow cancel <ref>...` cancels work and everything a group holds, and prints the results not yet woken to you. Read them in its reply, since no later wake brings them.
- `ow ls` lists the work that still runs.
- `ow wait [--timeout <seconds>] [<ref>...]` blocks until a job is ready and reports `{ ready, running, messagePending, note }`. It hands you no result.

Name the work with a few words that tell it apart from your other work, such as `unit tests`. The human sees the name in their list of running agents. A watch, serve or delegate starts in the folder you run `ow` from, so `cd <worktree> && ow watch --name tests -- bun test` runs the tests in that worktree.

Run a command that ends within a minute with `run_command`, and start a longer one with `ow watch`. Once the work you need runs, end your turn. pi wakes you with each result in a new turn, and the human can talk to you meanwhile. Only the wake delivers a result, apart from the results an `ow cancel` reply prints, so a turn that waits holds the human off and gains nothing: no `hc wait`, `sleep`, loop over `ow wait` or `ow ls`, or `manage_task` check on a running command.

Give anything the human must read or review inline in your reply, or as a file in your state folder, `~/.local/state/pi-agent/<project>/<work>/`, rather than as an agy artifact in your brain folder.
</tools>

<delegation>
`ow delegate` takes each `delegate` parameter a guide names as the flag of the same name in kebab case: `--name`, `--role`, `--model`, `--cwd`, `--goal`, `--message`, `--reviews`, `--allow-publish`, `--instructions-file`, `--design`, `--state`, `--group` and `--continues`. So `instructionsFile: <path>` is `--instructions-file <path>`, and `allowPublish: true` is `--allow-publish`. Write a long brief to a file under `/tmp` and pass it with `--message-file` in place of `--message`:

1. Write the brief to `/tmp/<name>.md`.
2. Start the delegate with `ow delegate --name "<name>" --role leaf --model <alias> --goal "<one sentence>" --message-file "/tmp/<name>.md"`. Start independent delegates one after another, and give the delegates of one piece of work the same `--group "<words>"`.
3. End your turn. pi wakes you with each answer, and with the verdict of a `--reviews` run.
</delegation>
