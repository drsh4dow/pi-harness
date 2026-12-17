---
name: wizard
description: Generate and check a Bash script that guides a person through setup or a cutover.
disable-model-invocation: true
---

# Wizard

Write one script. Only the user runs it. Never run or source any part of it, even with dummy input. Do not open a browser, perform the procedure, write `.env` or change CI.

1. Map the steps in order. Use the request and public setup instructions for key names and destinations. Never read `.env*`, logs, secret stores or credential variables. Never request, copy or print a credential. If a destination is unclear, leave that step manual. For Stripe, default to test keys and local setup.
2. Copy [template.sh](template.sh) to a fresh file with `mktemp "${TMPDIR:-/tmp}/wizard.XXXXXXXX.sh"`, unless the user named a new script path. Never overwrite a file. Use `edit` to change only `run_wizard`. Set `TOTAL_STAGES` and write one `stage` per step. Give the title and exact action, including the public URL when known. Use single-quoted literals. Rewrite text containing apostrophes. Never turn supplied text into shell code.
3. For a local token, pass its uppercase key name as the third argument. Tell the user to keep `.env` out of version control. The script asks the user before each write and hides input. Keep CI and other actions manual. Show the destination and have the user enter secrets there directly. Put `confirm` before any irreversible step.
4. Check the stage count, key names, destinations and quoting. Run `bash -n -- "$script"`. Run ShellCheck if available, including via `mise x shellcheck@0.11.0 -- shellcheck "$script"` if already installed. Install nothing. Fix any failures. Set mode `700`. Report the checks, what the script will change and the exact command to run it from the project root.
