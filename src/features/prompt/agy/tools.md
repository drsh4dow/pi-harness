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
