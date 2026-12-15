# TypeScript

Use the [kit mapping](../SPECIFICATION.md#shipped-kit-mapping) and [TypeScript template](../templates/typescript/) for the single-runtime setup. See also [Effect](effect.md) and [web UI](ui.md) when applicable. The notes below use the [kit's pinned dependencies](../templates/typescript/package.json), Bun 1.4.5 and Node 26; the additional examples use Vite 8.4.1 and StrykerJS 10.1.1.

## Kit

Follow the [kit installation and migration sequence](gates.md#the-gates). For a legacy repository, the pre-install formatter is `bunx oxfmt@0.81.0`. After `bun /path/to/dunst/scripts/kit.ts typescript /path/to/repo`:

- Review `package.json` and `tsconfig.json` against the installer's merge rules. Reconcile conflicts by hand, keeping the project's own tests alongside the gate tests. Run `bun install` and `node_modules/.bin/oxfmt` in the target to format the merged files.
- Use the [links API](../templates/fixtures/typescript/sample/) and its [placeholder values](../templates/fixtures/typescript/sample-fills.json) to map each ban to a real owner and exported function. Keep the environment owner and message in the ast-grep rule in sync with the lint ban. Preserve the [vendored file's size entry](../templates/typescript/size-limits.txt).
- Adjust the [registry generator](../templates/typescript/tools/registry.ts) constants together: reserved filename, export, entry type and the client supplying that type. If you rename the entry or registry, update `root-files`, `root-files-orphan` and `root-imports` in the boundary config too. Regenerate with `bun tools/registry.ts`.
- For a new repository without a baseline, omit `tools/budget.ts`. For a migration, use `node_modules/.bin/oxlint --fix <path>` for safe fixes, then review remaining violations.

Two migration traps for JSON APIs:

1. `eslint/sort-keys` can change the bytes of stored or returned JSON. [Pin](pins.md) the bytes first. If preserving order requires a file-specific override, use `approvedExemptions` under the [exception policy](../SPECIFICATION.md#exceptions-and-suppressions).
2. Exercise old requests and stored records against the boundary schema. A parser that silently replaces a value or changes a formerly accepted request into a 400 is a behavior change.

## Source root and edge file

`import/no-relative-parent-imports` rejects `../` imports. Use package subpath imports with extensions, such as `#src/client/config/index.ts`. For additional runtimes, map each directory separately, for example `"imports": { "#shared/*": "./src/shared/*", "#web/*": "./src/web/*" }`. Keep `allowImportingTsExtensions` with `noEmit` in the [tsconfig](../templates/typescript/tsconfig.json). Use `index.tsx` for an edge that contains JSX.

Under Vite, `import.meta.glob("./features/*/route.tsx", { eager: true })` resolves relative to the calling file. Add `vite/client` to `compilerOptions.types` and check the exported shape of each matched module, not just the glob call. Dependency-cruiser does not record glob edges. Verify the pattern cannot cross a boundary, and retain generated discovery if you cannot prove [typed discovery](../SPECIFICATION.md#discovery-and-registries). When replacing generation, remove the unused generator, registry, `--check` step and its fixture together and test the replacement.

Neither Node nor Bun supplies Vite's `import.meta.glob`; `bun build` can leave a call that throws `TypeError` at runtime. The kit instead imports feature edge files and pipes generated text through `oxfmt --stdin-filepath=<registry>` before comparing it.

## Ceiling

Audit the [oxlint ledger](../templates/typescript/oxlint.config.ts) against the [ledger policy](../SPECIFICATION.md#lint-ceiling-and-ledger). Review `ignorePaths`, `approvedOffs`, `approvedNarrowings` and `approvedExemptions` with the project maintainers. The config stores reasons as data and turns them into settings. Look beyond explicit `off` values:

- The Cloudflare preset delegates a set of correctness rules to the compiler on `.ts` files. Check the resolved rules for source and tests. `presetLooseningsUndone` restores rules the preset relaxes, including exhaustiveness checking. The config ignores itself because oxlint requires a default export that `import/no-default-export` rejects.
- The preset's `quality` plugin already covers much of [anti-slop](../templates/typescript/tools/oxlint/anti-slop/UPSTREAM.md). `no-module-mocking` recognizes `vi` and `jest`, not Bun. Scope `jest` to Bun tests or `vitest` to Vitest tests; a global Vitest plugin can fire `vitest/require-hook` on app code. Consider `react-perf`, `nextjs` or `vue` for those stacks. Check `.tsx` coverage when expanding the kit's `.ts` globs.
- Compare `node_modules/.bin/oxlint --rules --format=json` (`scope` and `category`) with `number_of_rules` from `node_modules/.bin/oxlint --format=json src`. Account for presets, JS plugins, exclusions and overrides rather than copying a count across upgrades. The original sample reported 652 rules, with four more when `usesEffect` was enabled.
- `typeAware` and `typeCheck` use `oxlint-tsgolint`. Confirm a compiler failure appears as `typescript(TS2322)` before relying on the combined command instead of a separate `tsc` step.

## Known collisions

See the [proof cases](../templates/fixtures/typescript/collisions/) and [test](../templates/collisions.test.ts), which match proof directories to `collisions` and `narrowedCollisions`. Recheck both sides with each spelling after changing plugins or pins. The type/value import case illustrates narrowing one option rather than turning a rule off.

Before declaring another collision, try these alternatives:

- For `no-void` and floating promises, keep the promise (`lastDelivery = deliver(note)`) and await it at a boundary the caller can wait on.
- For `prefer-readonly-parameter-types` with `Bun.serve`, narrow the `fetch` parameter to `Readonly<Pick<Request, "json" | "url">>` if those are the only members used.
- For `no-rest-spread-properties` and `prefer-object-spread`, copy properties explicitly or, if cloning is correct, use `Object.assign(structuredClone(value), { text })`.
- For `number-literal-case` with oxfmt, try decimal. For `no-ternary` with `prefer-ternary`, try an early return. Check `sort-imports` with oxfmt's import sorting off and `dot-notation` with `noPropertyAccessFromIndexSignature` before relaxing either.
- `value === globalThis.undefined` can satisfy `no-undefined`, `eqeqeq`, `no-typeof-undefined`, `no-null` and `strict-boolean-expressions` together. An awkward legal spelling is not proof of a collision.

A safety-comment requirement for type assertions plus the comment gate effectively bans the assertion. The [gate tests](../templates/typescript/tools/gates.test.ts) include a cast fixture.

## Boundaries

Check dependency-cruiser's module count. With TypeScript 7, the older compiler API parser can cruise zero modules and exit successfully. The [kit config](../templates/typescript/.dependency-cruiser.json) uses `parser: "swc"` and `tsPreCompilationDeps` to include type-only edges.

For multiple runtimes, replace the single-root assumptions in `folders-by-row` and the root and layer rules. Preserve `no-circular`. In `forbidden` rules, `to.pathNot` lists permitted destinations; `$1` reuses the capture from `from.path`. For example, with each runtime directly under `src/` alongside `shared/`:

```json
[
	{
		"name": "runtimes-apart",
		"severity": "error",
		"comment": "Cross runtimes through a contract in shared/.",
		"from": { "path": "^src/(?!shared/)([^/]+)/" },
		"to": { "path": "^src/", "pathNot": ["^src/$1/", "^src/shared/"] }
	},
	{
		"name": "contract-imports-no-runtime",
		"severity": "error",
		"comment": "Move runtime logic out of shared/.",
		"from": { "path": "^src/shared/" },
		"to": { "path": "^src/", "pathNot": ["^src/shared/"] }
	},
	{
		"name": "client-imports",
		"severity": "error",
		"comment": "Call clients from features, not the reverse.",
		"from": { "path": "^(src/[^/]+/)client/" },
		"to": { "path": "^src/", "pathNot": ["^$1(client|primitives)/", "^src/shared/"] }
	}
]
```

These are examples, not the whole [import map](../SPECIFICATION.md#layout-map-and-allowed-imports). Update the second `edge-file` destination exclusion for the new depth, for example `^src/(?:[^/]+/(?:features|client|primitives)|shared)/[^/]+(?:/index\.tsx|/index\.ts|)$` as a regex before JSON escaping. Keep the captured-prefix check for nested edges. The kit spells optional path segments `(x|)` because dependency-cruiser rejects nested quantifiers as unsafe. Its explicit captures cover six folder levels below `src/`; test deeper paths before relying on them.

Captured folder names become regex text without escaping. The kit skips importers below regex-special names such as `[id]/page.ts` to avoid false rejections. Prefer letters, digits, `-` and `_`. Where a framework dictates the names, add a mechanical check for those otherwise unchecked imports and include a negative route fixture.

## Bans

The [ban entries](../templates/typescript/tools/bans.ts) supply `globals`, `[object, property]` pairs and `[module, importNames]` tuples. `offs` allows an owner to use a spelling that another rule also bans, such as `node/no-process-env`. An override replaces a rule's options: restate every ban except the owner's. For multiple runtimes, generate overrides from a separate list for each. The [gate tests](../templates/typescript/tools/gates.test.ts) generate negative examples from those entries.

For React, check named imports of `useEffect`, `useLayoutEffect` and `useInsertionEffect`, plus `React` property accesses. A restricted `importNames` can also reject namespace imports. For timers, animation frames, idle callbacks and `fetch`, exercise bare globals and `globalThis` properties. Check `ipcRenderer` as a named import from `electron`.

`no-restricted-properties` cannot target `import.meta` as an object. Adapt the [environment rule](../templates/typescript/rules/no-import-meta-env.yml) for direct, optional, bracket and destructured access, including `({ env: name } = import.meta)`. A field named `env` on an unrelated object should pass.

## Comment check

The [ast-grep rule](../templates/typescript/rules/no-comments.yml) has two documents because `TypeScript` and `Tsx` scan different extensions. Both use `comment`, including JSX `{/* */}`; a shebang is a different node. Check `@ts-ignore`, `@ts-expect-error` and `oxlint-` and `oxfmt-` directives during [inventory](gates.md#the-comment-check).

## Baseline

Run `bun tools/budget.ts record`, `bun tools/budget.ts` to check, and `bun tools/budget.ts finish` at zero. See the [budget script](../templates/typescript/tools/budget.ts) and [cleanup precautions](gates.md#the-baseline). On moves, update all four stores:

- `oxlint-suppressions.json` from `--suppress-all` and `--prune-suppressions`;
- `.dependency-cruiser-known-violations.json` from `depcruise src --baseline`, including **both** ends of each edge;
- `budget.txt` for compiler and Effect codes outside native suppressions and each `rules/*.yml` match;
- `size-limits.txt` for file and folder counts.

## Mutation tool

For [Test value](gates.md#the-check-command), pin `@stryker-mutator/core` in `devDependencies`. StrykerJS has no Bun runner at the reference version, so use the command runner:

```sh
bunx stryker run --mutate 'src/features/billing/**/*.ts,!src/features/billing/**/*.test.ts' --testRunner command --commandRunner.command 'bun test src/features/billing' --reporters clear-text
```

A second `--mutate` replaces the first; pass one comma-separated list. Survivors can coexist with exit 0, so inspect the report. With Vitest, install `@stryker-mutator/vitest-runner` and replace the command runner options with `--testRunner vitest`.

## Check command

Run `bun run gates` or `bun run check` from the target root. Keep the sorted ast-grep scans, `depcruise` and `oxlint` sequence in the [manifest](../templates/typescript/package.json) synchronized with `rawSteps` in the budget script while migrating.
