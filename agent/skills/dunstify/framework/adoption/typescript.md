# TypeScript

## Kit

[TypeScript template](../templates/typescript/): [one runtime](../SPECIFICATION.md#shipped-kit-mapping), Bun 1.5.0, Node 26 and [pinned dependencies](../templates/typescript/package.json). For Effect, include the [project instructions](effect.md#project-instructions) and apply the [Effect checks](effect.md#ceiling). Choose the [web UI](ui.md#recommended-stack) after the application stack.

1. Check [tool coverage](gates.md#the-gates) before installing. For migrations, [pin](pins.md) stored and returned JSON bytes before fixes: `eslint/sort-keys` can reorder keys. Format separately with `bunx oxfmt@0.81.0`.
2. Apply the `typescript` kit and [map the workspace](turbo.md#map-the-work). Check `package.json` and `tsconfig.json` against merge rules. Resolve conflicts manually; keep project and gate tests. Run `sh tools/prepare.sh` and `node_modules/.bin/oxfmt` in the target.
3. Assign each ban an owner and exported function ([links API](../templates/fixtures/typescript/sample/), [sample fills](../templates/fixtures/typescript/sample-fills.json)). Match environment owner and message across ast-grep and oxlint. Keep the [vendored file's size entry](../templates/typescript/size-limits.txt).
4. Set reserved filename, export, entry type and supplying client together in the [registry generator](../templates/typescript/tools/registry.ts). On entry or registry renames, update boundary rules `root-files`, `root-files-orphan` and `root-imports`. Run `bun tools/registry.ts`.
5. For new projects without baselines, omit `tools/budget.ts`. For migrations, apply safe fixes with `node_modules/.bin/oxlint --fix <path>` and review the rest.

Replay old requests and stored records through the boundary schema. Silent substitutions and new 400s change behavior. For key-order overrides, use `approvedExemptions` under the [exception policy](../SPECIFICATION.md#exceptions-and-suppressions).

## Source root and edge file

Use package subpaths with extensions (`#src/client/config/index.ts`); `import/no-relative-parent-imports` rejects `../`. Map runtimes separately, e.g. `"imports": { "#shared/*": "./src/shared/*", "#web/*": "./src/web/*" }`. Pair `allowImportingTsExtensions` with `noEmit` in [tsconfig](../templates/typescript/tsconfig.json). Use `index.tsx` for JSX edges.

**Node and Bun:** keep the generated registry. It imports feature edges and formats via `oxfmt --stdin-filepath=<registry>` before comparing. Neither runtime provides Vite's `import.meta.glob`; `bun build` can leave a runtime `TypeError`.

**Vite 8.4.1:** `import.meta.glob("./features/*/route.tsx", { eager: true })` resolves relative to the caller. Before replacing the registry:

- Add `vite/client` to `compilerOptions.types`. Verify every matched module's exports, not just the glob call.
- Prove the pattern respects boundaries. Dependency-cruiser misses glob imports.
- Keep the generator unless you prove [typed discovery](../SPECIFICATION.md#discovery-and-registries). Then test the replacement and remove generator, registry, `--check` step and fixture together.

## Ceiling

Review `ignorePaths`, `approvedOffs`, `approvedNarrowings` and `approvedExemptions` with maintainers under [ledger policy](../SPECIFICATION.md#lint-ceiling-and-ledger). The [oxlint config](../templates/typescript/oxlint.config.ts) builds settings from these entries and reasons. Kit approvals don't transfer. When keeping a custom config, review each proposed change separately and port only approved entries with their reasons.

- **Presets:** check resolved source and test rules. Cloudflare delegates some `.ts` correctness checks to the compiler. `presetLooseningsUndone` restores relaxed rules including exhaustiveness. The config ignores itself: oxlint requires a default export forbidden by `import/no-default-export`.
- **Plugins:** `quality` covers much of [anti-slop](../templates/typescript/tools/oxlint/anti-slop/UPSTREAM.md). `no-module-mocking` recognizes `vi` and `jest`, not Bun. Scope `jest` to Bun tests or `vitest` to Vitest tests; global `vitest/require-hook` can flag app code. Consider `react-perf`, `nextjs` or `vue` where relevant. Check `.tsx` coverage when expanding `.ts` globs.
- **Counts:** compare `scope` and `category` from `node_modules/.bin/oxlint --rules --format=json` with `number_of_rules` from `node_modules/.bin/oxlint --format=json src`. Recount after upgrades, accounting for presets, JS plugins, exclusions and overrides. Original sample: 652 rules, four more with `usesEffect`.
- **Compiler:** `typeAware` and `typeCheck` use `oxlint-tsgolint`. Verify a type mismatch reports `typescript(TS2322)` before dropping `tsc`.

### Check declarations and constructors

On adoption and every upgrade, run these checks even if you maintain your own config:

1. Run `node_modules/.bin/oxlint --print-config`. Check the base rules and all matching overrides for representative source and test paths. Verify `eslint/one-var: ["error", "never"]` (printed as `"one-var": ["deny", "never"]`). If missing, seek approval for the ledger entry. Merging declarations can move work across a guard.
2. Lint temporary files in **both** paths before formatting. Two adjacent `const` statements must pass. Joining them with a comma must report `eslint(one-var)`. Check `new URL("https://example.org")` passes and dropping `new` reports `eslint(new-cap)`. Check the rule names, not just the exit code.
3. Keep the [paired gate tests](../templates/typescript/tools/gates.test.ts) in sync with local globs. For Effect, also [probe direct schema calls](effect.md#schema-calls).

## Known collisions

After plugin or pin changes, [retest](../templates/collisions.test.ts) both rules on every spelling. The test matches [proof directories](../templates/fixtures/typescript/collisions/) to `collisions` and `narrowedCollisions`. Type/value imports need only one option narrowed.

Try alternatives before claiming a collision:

- `no-void` and floating promises: retain `lastDelivery = deliver(note)` and await it at a caller-visible boundary.
- `prefer-readonly-parameter-types` with `Bun.serve`: narrow the `fetch` parameter to `Readonly<Pick<Request, "json" | "url">>` if only those members are used.
- `no-rest-spread-properties` and `prefer-object-spread`: copy explicitly or, if cloning is correct, use `Object.assign(structuredClone(value), { text })`.
- `number-literal-case` with oxfmt: try decimal. `no-ternary` with `prefer-ternary`: try early return. Check `sort-imports` with oxfmt import sorting off and `dot-notation` with `noPropertyAccessFromIndexSignature` before relaxing either.
- `value === globalThis.undefined` can satisfy `no-undefined`, `eqeqeq`, `no-typeof-undefined`, `no-null` and `strict-boolean-expressions` together. That's evidence against a collision, not a reason to qualify `undefined` throughout the project. If qualification only serves lint, [review the rule](gates.md#the-ceiling).

Requiring safety comments on assertions while banning comments effectively bans assertions. See the [cast fixture](../templates/typescript/tools/gates.test.ts).

## Boundaries

Check dependency-cruiser's module count: with TypeScript 7, the older compiler API parser can pass on zero modules. The [kit config](../templates/typescript/.dependency-cruiser.json) uses `parser: "swc"` and `tsPreCompilationDeps` for type-only edges.

For multiple runtimes, adapt `folders-by-row`, root and layer rules; keep `no-circular`. In `forbidden`, `to.pathNot` allows destinations and `$1` reuses the `from.path` capture. Example for runtimes directly under `src/` alongside `shared/`:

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

Complete the [import map](../SPECIFICATION.md#layout-map-and-allowed-imports) beyond these examples. Check:

- **Runtime depth:** update the second `edge-file` destination exclusion. Before JSON escaping: `^src/(?:[^/]+/(?:features|client|primitives)|shared)/[^/]+(?:/index\.tsx|/index\.ts|)$`.
- **Nested edges:** keep the captured-prefix check. Explicit captures cover six levels below `src/`; test deeper paths. Use `(x|)` for optional segments; dependency-cruiser rejects nested quantifiers as unsafe.
- **Route names:** captures become unescaped regex text. To avoid false rejections, the kit skips importers under names with regex characters like `[id]/page.ts`. Prefer letters, digits, `-` and `_`. For required special names, check imports mechanically and add a negative route fixture.

## Bans

[Ban entries](../templates/typescript/tools/bans.ts) supply `globals`, `[object, property]` pairs and `[module, importNames]` tuples. `offs` permits owner access despite overlapping rules like `node/no-process-env`. Overrides replace rule options: restate every other owner's bans. Generate overrides per runtime from separate lists. [Gate tests](../templates/typescript/tools/gates.test.ts) generate negatives from entries.

- React: check named imports of `useEffect`, `useLayoutEffect` and `useInsertionEffect` plus `React` properties. Restricting `importNames` can also reject namespace imports.
- Timers, animation frames, idle callbacks and `fetch`: test bare globals and `globalThis` properties. Check the `ipcRenderer` named import from `electron`.
- `no-restricted-properties` can't target `import.meta`. Adapt the [environment rule](../templates/typescript/rules/no-import-meta-env.yml) for direct, optional, bracket and destructured access, including `({ env: name } = import.meta)`. Unrelated `env` fields should pass.

## Comment check

The [ast-grep rule](../templates/typescript/rules/no-comments.yml) needs separate `TypeScript` and `Tsx` documents for different extensions. Both match `comment`, including JSX `{/* */}`, not shebangs. [Inventory](gates.md#the-comment-check) `@ts-ignore`, `@ts-expect-error`, `oxlint-` and `oxfmt-` directives.

## Baseline

Run `bun tools/budget.ts record`, `bun tools/budget.ts` to check, then `bun tools/budget.ts finish` at zero. Review the [budget script](../templates/typescript/tools/budget.ts) and [cleanup precautions](gates.md#the-baseline). On moves, update:

- `oxlint-suppressions.json` from `--suppress-all` and `--prune-suppressions`;
- `.dependency-cruiser-known-violations.json` from `depcruise src --baseline`, including **both** edge endpoints;
- `budget.txt` for compiler and Effect codes outside native suppressions and each `rules/*.yml` match;
- `size-limits.txt` for file and folder counts.

## Mutation tool

For [Test value](gates.md#the-check-command), pin `@stryker-mutator/core` in `devDependencies`. StrykerJS 10.1.1 lacks a Bun runner; use the command runner:

```sh
bunx stryker run --mutate 'src/features/billing/**/*.ts,!src/features/billing/**/*.test.ts' --testRunner command --commandRunner.command 'bun test src/features/billing' --reporters clear-text
```

Pass one comma-separated list; a second `--mutate` replaces the first. Inspect survivors even on exit 0. For Vitest, install `@stryker-mutator/vitest-runner` and replace command runner options with `--testRunner vitest`.

## Check command

Run `bun run gates` or `bun run check` at target root. During migration, match the [manifest](../templates/typescript/package.json) `native-gates` sequence (sorted ast-grep scans, `depcruise`, `oxlint`) to `rawSteps` in the budget script.
