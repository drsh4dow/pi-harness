# Shallow signals

Before merging modules or splitting a wide folder, check that the resolved import graph covers the files in question. For the [TypeScript kit](typescript.md#boundaries), run local `dependency-cruiser`:

```sh
node_modules/.bin/depcruise src --output-type json
```

Without it installed, `npx depcruise` can fetch an unrelated package.

- **Single importer:** reverse edges and count distinct importing files, not statements. Skip files imported only by their folder's edge (often a re-export). Otherwise, could the sole importer hide the part behind its interface?
- **Hub:** if more than a third of the folder's production files import it, keep it shared. Grouping around it can join unrelated concepts.
- **Name-stem sibling:** read both files. If `report-format` left `report` just to fit the cap, consider merging or making `report/` the module.
- **Concept count:** group tests, fixtures and scenarios with their source. The [width gate](../scripts/width.sh) still counts physical entries.

Before moving code, read it and apply the [deletion test](../SPECIFICATION.md#deep-modules-locality-and-the-deletion-test). Links alone don't show what changes together. For repeated rules, run a [copy scan](COPY-SCAN.md).
