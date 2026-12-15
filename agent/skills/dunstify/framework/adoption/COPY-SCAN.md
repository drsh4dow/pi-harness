# Copy scan

Identify changed paths and modules, but scan the **whole source root** for originals outside the diff.

1. Compare same-named top-level declarations across modules, even below the token threshold.
2. Run the [token scan](../SPECIFICATION.md#deep-modules-locality-and-the-deletion-test):

   ```sh
   report=$(mktemp -d)
   npx jscpd@5.4.3 --min-tokens 30 --min-lines 0 --reporters json --output "$report" src
   ```

   `--min-lines 0` keeps short, token-heavy clones. Read `duplicates` in `$report/jscpd-report.json`.

3. Keep cross-module pairs touching changed paths on **either** side. Skip import-only matches. Read both sites: must the same rule change in both, or is only the syntax alike?

Redirect real copies to one owner by [placement order](../SPECIFICATION.md#placement-order). Report both sites and their new home or why they belong apart.
