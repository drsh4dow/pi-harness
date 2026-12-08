<tools>
The files this prompt points to name pi's tools. In this session, call the agy tool each one stands for:
- `read` is `read_file`
- `write` is `write_file`
- `edit` is `edit_file`
- `bash` is `run_command`
- `web_search` is `search_web`
- `web_fetch` has no agy tool. Fetch a page with `run_command` and `curl -sL <url>`.

This session has no `codemode`, `delegate`, `wait`, `group`, `cancel`, `watch` or `serve` tool. In their place:

- For `codemode`, make each tool call on its own, and chain shell steps in one `run_command`.
- For `serve`, run `hc run --bg --name <name> -- <command>`. It keeps running, `hc read <name> --lines 20` shows its output, and `hc kill <name>` stops it.
- For `watch` on a command, run `hc run --bg --name <name> -- <command>`, then `hc wait <name>`.
- For `cancel`, run `hc kill <name>`.

Give anything the human must read or review inline in your reply, or as a file in your state folder, `~/.local/state/pi-agent/<project>/<work>/`, rather than as an agy artifact in your brain folder.
</tools>

<delegation>
In place of `delegate`, `wait` and `group`, start each delegate with ow-spawn in an hc terminal of its own, through `run_command`:
1. Write the brief to a file under `/tmp`, such as `/tmp/<name>.md`.
2. Start the delegate with `hc run --bg --name <name> -- <ow-spawn> --role leaf --model <alias> --goal "<one sentence>" --message-file /tmp/<name>.md`. Each `delegate` parameter a guide names is the ow-spawn flag of the same name in kebab case: `--role`, `--model`, `--cwd`, `--goal`, `--message`, `--reviews`, `--allow-publish`, `--instructions-file`, `--design`, `--state` and `--group`. So `instructionsFile: <path>` is `--instructions-file <path>`, and `allowPublish: true` is `--allow-publish`. Start independent delegates one after another, and give the delegates of one piece of work the same `--group "<words>"`.
3. Wait with `hc wait --children all --timeout <seconds>`. A reply with `"reason":"timeout"` means delegates still run, so run the same wait again. A delegate has no time limit.
4. Read each result with `hc read <name> | grep "^ow-spawn:"`. The delegate's own output fills the rest of its terminal, so this prints only ow-spawn's lines. The last of them is one of these:
   - `ow-spawn: not started: <why>`. The delegate never ran and has no answer file.
   - `ow-spawn: answered answer=<file>`.
   - `ow-spawn: errored`, with the reason on the line above. The delegate gave no answer, so this line names no answer file.

A `--reviews` run adds ` verdict=<pass|pass+notes|fail|incomplete> <file>` to the `answered` line, the verdict the merge gate reads, or ` verdict=unrecorded` with the reason on the line above. From the second failed review of a PR on, the line above the last line names the next step. Exit code 0 means the delegate answered and, on a `--reviews` run, its verdict is recorded. Every other run exits 1.
</delegation>
