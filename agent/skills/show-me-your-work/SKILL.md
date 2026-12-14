---
name: show-me-your-work
description: "Keep a decision trail with reasons, evidence and results."
---

# Show me your work

Keep a decision trail when requested or useful for substantial work. Record choices a successor might undo without the reason, such as a change of approach, a rejected alternative or a revert. Skip routine steps and per-iteration logs.

The primary keeps `decisions.tsv` outside git in the selected state folder, `~/.local/state/pi-agent/<project>/<work>/`. Workers return decisions and evidence to the primary. The trail supplements `STATE.md`: the user's goals and amendments belong in `## Agreement`, and current status and next steps in `## Progress`. A log entry changes neither the agreement nor permission to act.

## Append a decision

Run `scripts/log.sh <logfile> <phase> <decision> <why> <evidence> <result>`. It adds the timestamp and writes the header on first use. See [the TSV template](references/decision-log-template.tsv).

Use plain words and single-line cells. Name what changed and why. Point to evidence someone can check, such as a commit, PR, trace, screenshot or `file:line`. State the result, including when it is still open or inconclusive.

```text
2026-05-24T12:30:00Z	widget	rejected the migration	the baseline screenshots were blank	baseline/widget.png	recaptured the baseline
```

Append corrections as new rows that identify the decision they supersede. Never rewrite or delete earlier rows.

## Review the trail

Read it with `column -s$'\t' -t decisions.tsv`. Follow evidence pointers and check that the artifacts support the claims.

For a transcript audit, identify the rows and sessions in scope. Use `$PI_SESSION_FILE` for this run. Never glob across projects. Compare decisions to actual messages, tool calls and results. Add missing consequential choices and supersede incorrect entries.

For an optional independent audit, give a fresh worker the log path, relevant session paths and rows to review. Prefer `opus` when a different model family wrote the entries. Ask for weak evidence, skipped checks, risky decisions and omissions. Report the model and any flags with the affected rows. No findings is a valid result.
