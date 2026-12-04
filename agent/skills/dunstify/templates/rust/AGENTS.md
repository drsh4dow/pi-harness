# <fill-repo-name>

Run `just check` before every commit. It must exit 0. While you work, `just gates` runs every gate without the tests. Run `just tools` once to install the pinned ast-grep, cargo-deny and cargo-machete and to fetch the advisory database, and again to refresh it.

Read `CODING_STANDARDS.md` before you add, move or name a file, and when the check names a ban, a boundary or the folder rule.
