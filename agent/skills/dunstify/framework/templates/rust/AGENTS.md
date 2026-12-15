# <fill-repo-name>

Use Node 26 and `npm install --ignore-scripts` for workspace checks. Run `just tools` to install pinned ast-grep, cargo-deny and cargo-machete. Rerun to refresh the advisory database.

Before every commit, `just check` must exit 0. `just gates` skips tests.

Read `CODING_STANDARDS.md` before adding, moving or naming files and on ban, boundary or folder rule failures.
