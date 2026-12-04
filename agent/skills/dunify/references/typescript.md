# TypeScript

The kit was checked on TypeScript 7.0.2, oxlint 1.96.0, oxlint-tsgolint 7.0.2009, `@cloudflare/oxlint-config` 0.2.0, oxfmt 0.81.0, dependency-cruiser 18.9.0, ast-grep 0.51.3, Bun 1.4.5 and Node 26. The mutation tool was checked on StrykerJS 10.1.1. The Vite facts were checked on Vite 8.4.1.

## Kit

The kit in [`templates/typescript/`](../templates/typescript/) holds every config and gate of a one-runtime Bun or Node repo, at the versions above. Copy it, fill in the repo's values, and author nothing it already holds:

```sh
bun <this skill>/scripts/kit.ts typescript <repo>
cd <repo> && bun install && node_modules/.bin/oxfmt
```

`kit.ts` copies each kit file, `tools/width.sh`, `tools/expiry.sh` and `tools/markdown.sh` among them, and merges `package.json`, with its `#src/*` import, and `tsconfig.json` into the repo's own, the kit's keys winning. A file the repo already has stays, and the script prints `kept <path>` with the kit's path, so fold that one in by hand. A kept `src/registry.ts` needs no folding, since `bun tools/registry.ts` writes it. A second run changes nothing. oxfmt orders the merged `package.json` keys, and formats the sources once before any move. The kit's collisions are proven, so once the code has moved, `node_modules/.bin/oxlint --fix` may apply oxlint's safe fixes before you fix the rest by hand.

The kit marks each value the layout map of step 2 decides with a `<fill-…>` placeholder. Replace each one with the repo's own. The gates test fails while one is left, naming its file and line:

| File                                    | Values                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tools/bans.ts`                         | one entry per ban: the owner's glob, as `<fill-fetch-owner>`, `<fill-config-owner>`, `<fill-store-owner>` and `<fill-server-owner>`, the function to `use` instead, as `<fill-fetch-function>`, and the `globals`, `properties` and `imports` it bans. `offs` names a ceiling rule the owner may break, such as `node/no-process-env` for the owner of the environment. Delete an entry the map gives no owner. |
| `rules/no-import-meta-env.yml`          | `<fill-config-owner>` and `<fill-config-function>`, as in the config ban.                                                                                                                                                                                                                                                                                                                                       |
| top of `tools/registry.ts`              | `<fill-server-owner>`, the client whose `index.ts` exports the entry type, and the registry's path, the reserved file, the export each one holds and that export's type. The kit's `src/registry.ts` is the empty registry of a repo with no feature yet. With no registry to replace, delete both files, the `--check` call in `check` and its case in `tools/gates.test.ts`.                                  |
| `CODING_STANDARDS.md`, `AGENTS.md`      | `<fill-repo-name>`, `<fill-features>`, `<fill-store-owner>`, `<fill-store-file>`, `<fill-config-owner>` and every other row of the layout map. Keep the gate table.                                                                                                                                                                                                                                             |
| top of `oxlint.config.ts`               | `ignorePaths`, and the approvals `approvedOffs`, `approvedNarrowings` and `approvedExemptions`. The kit ships each reason bare and no exemption, so a run writes its own approval into a reason at step 2. A one-file exemption ends with `until <YYYY-MM-DD>`. Delete the shipped approvals the user has not given.                                                                                            |
| `.dependency-cruiser.json`              | the entry `src/index.ts` and the registry `src/registry.ts` in `root-files`, `root-files-orphan` and `root-imports`, when the map names other files.                                                                                                                                                                                                                                                            |
| `markdown-paths.txt`, `size-limits.txt` | the paths the repo adds and the exceptions the user grants.                                                                                                                                                                                                                                                                                                                                                     |

Step 2's rules off are the ledger's own records, so list them from it with `n/a` for the count: `collisions` and `narrowedCollisions`, proven below, `standingChoices`, and the 17 correctness rules the preset turns off in `.ts` files because the compiler reports them, `constructor-super`, `getter-return`, `no-class-assign`, `no-const-assign`, `no-dupe-class-members`, `no-dupe-keys`, `no-func-assign`, `no-import-assign`, `no-new-native-nonconstructor`, `no-obj-calls`, `no-redeclare`, `no-setter-return`, `no-this-before-super`, `no-undef`, `no-unreachable`, `no-unsafe-negation` and `no-with`. Add the rules the repo's own config had off, with their counts from `measure.ts`.

Two kept values recur on a JSON API:

- `eslint/sort-keys` reorders the keys of an object the program serializes, which changes its bytes. Keep the old order with a dated `approvedExemptions` entry that turns `eslint/sort-keys` off for that one file.
- A schema at a boundary accepts every value the old code accepted, a stored record included, so a parse never turns a request the old code took into a 400, or a stored value into a new one.

`tools/gates.test.ts` runs each gate on a temp copy of the repo, so a killed run leaves no fixture in it. It writes one fixture per ban from `tools/bans.ts`, using every spelling the entry lists, so a new ban needs only its entry. The check passes raw on the kit's sample in 8 s.

## Source root and edge file

The source root is `src/`. A folder's edge file is `index.ts`, or `index.tsx` when it holds JSX, at every depth inside a feature, a client or `primitives/`. The ceiling's `import/no-relative-parent-imports` rejects every `../` import, so cross folders with package.json subpath imports, one entry for `shared` and one per runtime directory, such as `"imports": { "#shared/*": "./src/shared/*", "#web/*": "./src/web/*" }`. Write the extension in each import, and set `allowImportingTsExtensions` with `noEmit` in the tsconfig. The compiler, oxlint, dependency-cruiser and Vite all resolve them.

Under Vite, replace each registry with `import.meta.glob("./features/*/route.tsx", { eager: true })`, a path relative to the calling file, and add `"types": ["vite/client"]` to the tsconfig so the compiler knows `glob`. dependency-cruiser records no edge for the call, so the glob may name a reserved file that the edge-file rule rejects in a static import.

Bun and Node have no `import.meta.glob`. Both throw `TypeError` at run time, and `bun build` leaves the call in place. Without Vite, the kit's `tools/registry.ts` writes the registry from the reserved files. The registry imports each feature's edge file, and the generator pipes its text through `oxfmt --stdin-filepath <registry path>`, so `--check` compares formatted text.

A contract's schemas need a schema library, so a parse proves each value. Where the repo has none, put the pick of one in the questions of step 2.

## Ceiling

`oxlint.config.ts` is the ledger. It extends `@cloudflare/oxlint-config`, turns every stable category on at error, adds the `node` plugin, and gives `jest` to `**/*.test.ts` only, since bun's test API is jest's. Bun and Node have no Vite, so the preset's `vitest` plugin is dropped: `vitest/require-hook` fires on app code. It runs `typeAware` and `typeCheck` through `oxlint-tsgolint`, so compiler errors arrive as `typescript(TS2322)` and the check needs no `tsc` run. `tsrs`, the preset's optional backend, gives the same diagnostics on TypeScript 7.1 beta. `tsconfig.json` holds the strict options that TypeScript 7 does not default to.

The ledger keeps each reason as data: `collisions`, `narrowedCollisions` and the approvals map each rule to its reason, and the config turns them into rule settings, so it holds no comment. It undoes the preset's loosenings, in `presetLooseningsUndone`, such as `considerDefaultExhaustiveForUnions` on `typescript/switch-exhaustiveness-check` and the seven rules it turns off in tests. `oxlint.config.ts` is in its own ignore list, since oxlint loads only a default export, which `import/no-default-export` rejects.

Of anti-slop's rules, the preset's `quality` plugin covers twelve. The kit turns on five that it leaves, `no-runtime-typeof`, `no-shape-in-symbol-names`, `no-unknown-parameters`, `require-readable-spacing` and `require-safety-comment-for-type-assertion`, vendored in `tools/oxlint/anti-slop/` at the commit its `UPSTREAM.md` records. `no-module-mocking` stays off, since it sees only `vi` and `jest`.

`oxlint --rules --format=json` lists every rule with its `scope` and `category`. `number_of_rules` from `oxlint --format=json src` is 653 on the sample: the 635 non-nursery rules of the nine plugins, the preset's 15 JS rules and 5 nursery rules, and the five anti-slop rules, less the 7 that are off. `usesEffect` adds 4. Before you turn a rule off, confirm the count still adds up.

The size rules are in the ledger. `eslint/max-lines` is 600. `eslint/max-lines-per-function` and `eslint/max-statements` are off as a standing choice, since the file cap, `eslint/complexity` and `eslint/max-depth` bound a function. `eslint/complexity`, `eslint/max-depth` and `eslint/max-params` stay on at 20, 4 and 3. A file cap exception is an `approvedExemptions` entry for that one file that sets `eslint/max-lines` to its line count.

Add `react`, `react-perf` and `jsx-a11y` rules for React and `nextjs` or `vue` for those. Under Vite, give `vitest` to test files instead of `jest`.

## Known collisions

Each pair has a folder in [`templates/fixtures/typescript/collisions/`](../templates/fixtures/typescript/collisions/), named `<off side>--<kept side>`, with one file per spelling. [`templates/collisions.test.ts`](../templates/collisions.test.ts) turns both sides on, lints each spelling, and expects each to fail a side. It also expects the ledger's `collisions` and `narrowedCollisions` to match the folders one to one. Do not prove these again at the kit's versions:

- `import/no-named-export` with `import/no-default-export`, and `import/prefer-default-export` with `import/no-default-export`. Both are off.
- `oxc/no-async-await` with `typescript/promise-function-async` and `promise/prefer-await-to-then`. The first is off.
- `node/no-top-level-await` with `unicorn/prefer-top-level-await`. The first is off.
- `eslint/no-duplicate-imports` with `import/consistent-type-specifier-style` at the preset's `prefer-top-level`, on a module imported for a type and a value. The first is narrowed with `{ "allowSeparateTypeImports": true }`.

`anti-slop/require-safety-comment-for-type-assertion` and the comment check together reject every `as`. That is a ban and no collision, so both stay on unless the user says otherwise.

A collision you find later gets its proof folder and its ledger entry together, and the test fails until both exist. These pairs no longer collide, since one spelling passes both, so both sides stay on:

- `eslint/no-void` with the floating-promise rules. Keep the promise, `lastDelivery = deliver(note)`, and await it in a function the caller can wait on.
- `typescript/prefer-readonly-parameter-types` with `Bun.serve`'s `fetch`. Type the parameter `Readonly<Pick<Request, "json" | "url">>`.
- `oxc/no-rest-spread-properties` with `eslint/prefer-object-spread`. Copy the properties by name, or use `Object.assign(structuredClone(value), { text })`.
- `unicorn/number-literal-case` with oxfmt. Write the number in decimal.
- `eslint/no-ternary` with `unicorn/prefer-ternary`, by an early return. `unicorn/no-nested-ternary` with oxfmt. `eslint/sort-imports` with oxfmt without `sortImports`. `typescript/dot-notation` with `noPropertyAccessFromIndexSignature`.

`eslint/no-undefined` with `eqeqeq`, `unicorn/no-typeof-undefined`, `unicorn/no-null` and `typescript/strict-boolean-expressions` passes only `value === globalThis.undefined`. That is no collision, so it goes on the list of step 2 with that spelling. Run 2's vitest and React pairs were not proven again. No oxlint rule demands a doc comment, so leave the `jsdoc` plugin out.

## Boundaries

The kit's `.dependency-cruiser.json` holds the rows of one runtime: `folders-by-row`, `root-files`, `root-files-orphan`, `root-imports`, `feature-imports`, `client-imports`, `primitives-imports` and `edge-file`, and `no-circular` rejects every cycle. `root-files` lets only the entry, the registry and tests sit directly in `src/`, and `root-files-orphan` rejects any other root file that imports nothing and that nothing imports, since a rule on edges never sees it. A root file that only something else imports fails the importer's rule. `root-imports` lets root files import only the registry and the edge files of features, `client/` and `primitives/`. For several runtimes, add the rules below. dependency-cruiser parses TypeScript through the compiler API of TypeScript 6 and older. Under TypeScript 7 it cruises 0 modules and exits 0 unless `parser` is `"swc"`, so confirm its summary counts your modules. Write one `forbidden` rule per layout row, with the row's Imports column in `to.pathNot`. `$1` reuses the runtime directory that `from.path` captured, which is `src/` itself for a project with one runtime, and the rule catches `import type` edges too. Run it as `depcruise src --output-type err-long`, which prints each rule's `comment` under its violation and exits with the violation count. The rows for a runtime directory, the contract and `client/` in `.dependency-cruiser.json`, a format the ceiling does not lint, hold for one runtime and for several:

```json
{
	"forbidden": [
		{
			"name": "runtimes-apart",
			"severity": "error",
			"comment": "A runtime directory imports only its own files and shared/. Cross to another runtime through a contract in shared/.",
			"from": { "path": "^src/(?!shared/|features/|client/|primitives/)([^/]+)/" },
			"to": { "path": "^src/", "pathNot": ["^src/$1/", "^src/shared/"] }
		},
		{
			"name": "contract-imports-no-runtime",
			"severity": "error",
			"comment": "shared/ holds types and schemas, and imports only shared/.",
			"from": { "path": "^src/shared/" },
			"to": { "path": "^src/", "pathNot": ["^src/shared/"] }
		},
		{
			"name": "client-imports",
			"severity": "error",
			"comment": "client/ imports only primitives/ and shared/. Call client/ from a feature.",
			"from": { "path": "^(src/(?:(?!features/|client/|primitives/)[^/]+/|))client/" },
			"to": { "path": "^src/", "pathNot": ["^$1(client|primitives)/", "^src/shared/"] }
		}
	],
	"options": {
		"parser": "swc",
		"tsPreCompilationDeps": true,
		"tsConfig": { "fileName": "tsconfig.json" },
		"doNotFollow": { "path": "node_modules" }
	}
}
```

Add one rule that holds the edge file at every depth. `from.path` captures the importer's folders, one per group. The first `pathNot` entry allows a file directly in one of those folders, or the `index.ts` of a folder directly in one of them. The second allows a file directly in `features/`, `client/`, `primitives/` or `shared/`, or the edge file of a folder there, since the row rules judge those imports. Six folder levels below `src/` get a group each, and an import from deeper fails closed. dependency-cruiser refuses a quantifier inside a quantified group as an unsafe regex, so each optional part is written `(x|)`.

dependency-cruiser pastes each captured folder name into `pathNot` as regex, and it has no escape. So `from.pathNot` skips an importer below a folder whose name holds a regex character, which would otherwise reject `[id]/page.ts` importing `./data.ts`. Imports from those folders go unchecked. Name folders with letters, digits, `-` and `_`. Where a framework names them, such as Next.js routes, each route file imports only edge files, and you list those folders in `CODING_STANDARDS.md` as checked by review.

```json
{
	"name": "edge-file",
	"severity": "error",
	"comment": "Import a folder from outside it only through its edge file, index.ts.",
	"from": {
		"path": "^(src/)([^/]+/|)([^/]+/|)([^/]+/|)([^/]+/|)([^/]+/|)([^/]+/|)(.*/|)[^/]+$",
		"pathNot": "[\\[\\]()+*?^$|{}\\\\.][^/]*/"
	},
	"to": {
		"path": "^src/",
		"pathNot": [
			"^$1(?:$2(?:$3(?:$4(?:$5(?:$6(?:$7(?:$8|)|)|)|)|)|)|)[^/]+(?:/index\\.tsx|/index\\.ts|)$",
			"^src/(?:(?!features/|client/|primitives/)[^/]+/|)(?:features|client|primitives|shared)/[^/]+(?:/index\\.tsx|/index\\.ts|)$"
		]
	}
}
```

## Bans

The ledger builds every ban from `tools/bans.ts` into `eslint/no-restricted-imports`, `eslint/no-restricted-globals` and `eslint/no-restricted-properties` on `src/**`, which print each message as help. A banned global is banned as a `globalThis` property too. Each owner gets an override that restates every ban but its own, since an override replaces a rule's options. For several runtimes, give each runtime directory its own file of bans.

Seed these bans for a React stack:

- `useEffect`, `useLayoutEffect` and `useInsertionEffect` from `react`, and the same names on `"object": "React"`. A restricted `importNames` also rejects `import * as React`.
- `setTimeout`, `setInterval`, `requestAnimationFrame` and `requestIdleCallback` as globals. `unicorn/prefer-global-this` already turns `window.` into `globalThis.`.
- `fetch` the same way, and `ipcRenderer` from `electron` through `importNames`.

`eslint/no-restricted-properties` cannot name `import.meta` as an object, so the kit's `rules/no-import-meta-env.yml` bans `import.meta.env`, `import.meta?.env`, `import.meta["env"]`, and `env` taken from `import.meta` by a destructuring declaration or assignment, such as `({ env: name } = import.meta)`, outside the config owner, with the config ban's message. A field named `env` on any other object passes. Give each other `import.meta` property a ban the same way.

## Comment check

The kit's `rules/no-comments.yml` is the rule of [`gates.md`](gates.md#the-comment-check) as two YAML documents, one for `TypeScript` and one for `Tsx`, since each language scans only its own extensions. Both grammars name every comment `comment`, JSX `{/* */}` included, and a shebang is no comment node.

A directive is a comment, so the check rejects `@ts-expect-error`, `@ts-ignore` and every `oxlint-` and `oxfmt-` directive. Turn a rule off for some files with an `approvedExemptions` entry instead, once the user approves it in step 2 or step 5 of `SKILL.md` calls for it.

## Baseline

The kit's `tools/budget.ts` holds the baseline. Each verb reads the tools' own output, so a rerun after a crash converges:

- `bun tools/budget.ts record` writes oxlint's counts to `oxlint-suppressions.json` through `--suppress-all` and `--prune-suppressions`, the boundary edges to `.dependency-cruiser-known-violations.json` through `depcruise src --baseline`, and to `budget.txt` the counts no native baseline holds: the type checker's `typescript(TS…)` codes and each `rules/*.yml` match, per file and rule. It writes a `baseline` line in `size-limits.txt` for each folder over 20 entries, and switches `check` to its baseline form. Once `budget.txt` exists, `record` writes only lower counts: it exits 1 and writes nothing while any count is above the baseline or new to it, and names each one. Commit what it writes.
- `bun tools/budget.ts`, the check's step while a baseline exists, fails on a count above the baseline. It also fails on a count below it, so you run `record` and commit the lower count.
- `bun tools/budget.ts finish`, at step 6, exits 1 while any count is left. Then it deletes the three baseline files, `pins/`, `tools/pin.ts` and itself, and restores the raw tool calls in `check`.

oxfmt needs no baseline, since `oxfmt` rewrites every file. `oxlint-suppressions.json` and `budget.txt` key each entry by file path, and `.dependency-cruiser-known-violations.json` by the paths of both ends of an edge, so a move renames the path in all three with the same scripted rewrite as its importers.

## Behavior pin

The kit's `tools/pin.ts` proves that a change keeps every value the program stores, sends or prints. Write a scenario, such as `pins/links.scenario`, then run `bun tools/pin.ts record pins/links.scenario` before the move and `bun tools/pin.ts compare pins/links.scenario` after. `record` writes `pins/links.pin`. `compare` runs the scenario again and exits 1 on any byte that differs from the pin, printing the first differing line with its column and its step. Write no pin by hand, and commit both files, so `compare` reruns on the merged tip.

A scenario holds one line per setting or step, and runs its steps in order:

| Line                             | What it does                                                                                                            |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `env NAME=value`                 | sets a variable for the serve command and each `run` step                                                               |
| `serve <url> <command>`          | starts the program once as `exec <command>`, waits until `<url>` answers, and stops it after the last step. At most one |
| `header <name>`                  | a response header that each `http` step pins                                                                            |
| `mask <regex>`                   | turns each match in a pinned value into `{masked}`. Mask only generated ids and clock times                             |
| `http <METHOD> </path> [<body>]` | sends a request to the serve URL, and pins its status, the `header` names and its body                                  |
| `run <command>`                  | runs the command with `sh -c`, and pins its exit code and stdout                                                        |
| `read <path>`                    | pins the file's bytes, or `missing`                                                                                     |

`{dir}` in a line becomes a fresh empty folder for each run, and `{port}` a free port. `tools/pin.ts` writes both back as `{dir}` and `{port}` in each pinned value, and normalizes nothing else, so point every file the program writes into `{dir}`. A value that is not UTF-8 stops the run. The pin holds `step <n>: <scenario line>` for each step, then that step's `status`, `header`, `body`, `exit`, `stdout` or `bytes` lines, each value one JSON string. The sample's scenario:

```text
env PORT={port}
env LINKS_FILE={dir}/links.json
serve http://localhost:{port} bun src/index.ts
header content-type
mask [0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}
http POST /links {"url":"http://localhost:{port}/health"}
http GET /links
read {dir}/links.json
```

## Mutation tool

Use StrykerJS, with `@stryker-mutator/core` pinned in `devDependencies`. It has no bun runner, so its `command` runner runs the module's tests:

```sh
bunx stryker run --mutate 'src/features/billing/**/*.ts,!src/features/billing/**/*.test.ts' --testRunner command --commandRunner.command 'bun test src/features/billing' --reporters clear-text
```

`--mutate` takes one comma-separated list, since a second `--mutate` replaces the first. The run prints each survivor and the mutation score of each file, writes no file, and exits 0 while mutants survive. Under Vite, add `@stryker-mutator/vitest-runner` and pass `--testRunner vitest` in place of the command runner.

## Check command

The kit's `package.json` holds `check`, which runs oxfmt, oxlint, dependency-cruiser, the comment check, the `import.meta.env` rule, width, expiry, markdown, the registry's `--check` and `bun test`. Put the repo's own test command in place of `bun test`. Keep the run of calls from `oxlint` through the last ast-grep call as the kit ships it, since `record` swaps that run for `bun tools/budget.ts` and `finish` swaps it back. `@swc/core` and `@ast-grep/cli` fetch their binaries in postinstall scripts, so the kit lists both in `trustedDependencies`.
