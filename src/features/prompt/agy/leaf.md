This session has no `codemode`, `delegate`, `wait`, `group`, `cancel`, `watch` or `serve` tool. In their place:

- For `codemode`, make each tool call on its own, and chain shell steps in one `run_command`.
- For `serve`, start the command with `run_command` (`IsDaemon: true`), check output with `manage_task` (`status`), and stop it with `manage_task` (`kill`).
- For `watch` on a command, run it with `run_command` (a short `WaitMsBeforeAsync` backgrounds it and wakes you when it finishes).
- For `cancel`, run `manage_task` (`kill`).

Give anything the human must read or review inline in your reply, or as a file in your state folder, `~/.local/state/pi-agent/<project>/<work>/`, rather than as an agy artifact in your brain folder.
