# <fill-repo-name>

Use Node 26 and `npm install --ignore-scripts`. `just tools` installs pinned ast-grep, cargo-deny and cargo-machete. Rerun to refresh advisories.

`just check` must exit 0 before commits. `just gates` skips tests.

Read `CODING_STANDARDS.md` before adding, moving or naming files and after ban, boundary or folder failures.

Avoid lint-only aliases, layers, obscure expressions or reordering. No clear fix? Keep the rule, report why and seek narrow ledger approval.
