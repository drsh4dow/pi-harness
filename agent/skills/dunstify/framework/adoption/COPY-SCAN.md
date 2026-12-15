# Copy scan

Choose the module boundaries and paths under review first. Even if you only changed one feature, scan the whole source root and keep pairs with **either** side in the changed paths. Scanning the diff alone misses the original of a new copy.

1. Compare top-level declarations with the same name in different modules. Read similar definitions even when they are too short for token matching.
2. Run the [specification's token scan](../SPECIFICATION.md#deep-modules-locality-and-the-deletion-test), for example:

   ```sh
   report=$(mktemp -d)
   npx jscpd@5.4.3 --min-tokens 30 --min-lines 0 --reporters json --output "$report" src
   ```

   `--min-lines 0` prevents the tool's separate line threshold from hiding short but token-heavy clones. Read the `duplicates` array in `$report/jscpd-report.json`.

3. Discard import-only clones and pairs inside a single module. Read both sides of each remaining match. Do they represent the same rule that should change together, or only similar syntax?

For each real copy, choose one owner by the [placement order](../SPECIFICATION.md#placement-order) and redirect the callers. Report the two sites and their new home, or why the apparent copies belong apart.
