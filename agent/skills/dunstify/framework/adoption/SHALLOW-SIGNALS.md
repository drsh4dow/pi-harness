# Shallow signals

Use the [four signals and deletion test](../SPECIFICATION.md#deep-modules-locality-and-the-deletion-test) to review a module or plan a folder split. Start with the repository's resolved import graph. For the [TypeScript kit](typescript.md#boundaries), run the local binary:

```sh
node_modules/.bin/depcruise src --output-type json
```

The package is `dependency-cruiser`. Running `npx depcruise` without it installed can fetch an unrelated package. Check that the graph includes the files you intend to group.

- **Single importer:** reverse the edges and count distinct importing files, not import statements. Skip a file whose only importer is its folder's edge file: a re-export tells you little about the concept. Otherwise, inspect whether the importer can hide the part behind its interface.
- **Hub:** compare distinct importers in the folder with the folder's production file count. Set shared vocabulary aside before drawing groups; grouping around it can pull unrelated concepts together.
- **Name-stem sibling:** compare file stems, then read both sides. Was `report-format` cut out of `report` just to fit the cap? Consider folding it back or making `report/` the module.
- **Concept count:** keep tests, fixtures and scenarios with the source they describe when sketching groups. Check the result with the [width gate](../scripts/width.sh), which still counts physical entries.

Read the code before moving it. Connected components, label propagation and modularity cluster links, not necessarily concepts that change together. If two candidate groups repeat a rule, run a [copy scan](COPY-SCAN.md).
