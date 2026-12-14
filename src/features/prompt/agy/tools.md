For pi's tools, use these agy tools:

- `read` is `read_file`
- `bash` is `run_command`
- `web_search` is `search_web`
- `web_fetch` has no agy tool. Fetch a page with `run_command` and `curl -sL <url>`.

This session has no `codemode` tool. Make each tool call on its own, and chain shell steps in one `run_command`.

For pi's background work, run `ow <tool>` with `run_command`. Each call reaches the pi that started you and prints its reply as JSON. A start prints a handle, and its `ref` names the work in later calls.

- `ow watch --name <n> [--deadline <s>] -- <cmd...>` runs a command that wakes you once it exits.
- `ow serve --name <n> [--ready <text>] -- <cmd...>` runs a long-running command, such as a dev server, until you cancel it.
- `ow group --name <n> <ref>...` moves work into one group, which wakes you once with every result.
- `ow cancel <ref>...` cancels work and prints the results not yet delivered to you.
- `ow wait [--timeout <s>] [<ref>...]` hands you no result.
- `ow ls` lists the work that still runs.

Work starts in the folder you run `ow` from, so `cd <worktree> && ow watch --name tests -- bun test` runs the tests there.

Run a command that ends within a minute with `run_command`, and start a longer one with `ow watch`. Once the work you need runs, end your turn. pi wakes you with each result in a new turn. Don't poll with `ow wait`, `ow ls` or `manage_task`.

Give anything the human must read or review inline in your reply or in a file they can access, rather than as an agy artifact in your brain folder.
