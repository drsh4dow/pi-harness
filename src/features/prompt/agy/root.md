- `ow delegate --name <n> --model <alias|provider/id> --thinking <level> (--message <text> | --message-file <path|->) [--cwd <dir>] [--instructions-file <path>] [--group <name>]` starts a worker that wakes you with its answer.
- `ow delegate --continues <ref> [--message <text> | --message-file <path|->] [--group <name>]` resumes that worker.

Pass the assignment on stdin with `--message-file -`:

```sh
ow delegate --name verify --model astra --thinking medium --message-file - <<'EOF'
Read ~/.pi/agent/worker.md before anything else.
Verify the retry patch in this worktree. Report any case that exceeds three attempts.
EOF
```
