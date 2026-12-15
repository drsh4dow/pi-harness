# Effect

This extends the [TypeScript adoption notes](typescript.md). Reference versions: `@effect/tsgo` 0.69.0, oxlint 1.93.0, oxlint-tsgolint 7.0.2007, TypeScript 7.0.2, effect 4.1.4 and ast-grep 0.51.3. The patched linter's supported versions may differ from the kit's.

## Source root and edge file

Apply the [layout map](../SPECIFICATION.md#layout-map-and-allowed-imports) to Effect's service model:

- In a multi-runtime contract, keep shared `Schema` definitions, `Schema.TaggedError` failure schemas and `effect/rpc` group declarations separate from their handlers. In a single runtime, keep those declarations with their owner.
- Pair a client's `Context.Service` with its `Layer`. Inside `Effect.gen`, `yield* Service` avoids the `react/rules-of-hooks` diagnostic for `Service.use(...)`.
- Provide layers at the runtime entry and run the program there through one owned runner. Other code returns an Effect.

## Ceiling

`@effect/tsgo` patches the installed oxlint, oxlint-tsgolint and TypeScript so that oxlint carries the Effect rules as `effecttsgo/*`. Read the supported versions from the table between the `supported-components` markers in `node_modules/@effect/tsgo/README.md`. Pin `oxlint`, `oxlint-tsgolint` and `typescript` to exact versions from it, since they often trail npm `latest`. Add `"prepare": "effect-tsgo patch --oxlint"` to the `package.json` scripts.

Set `usesEffect` to `true` in the [kit ledger](../templates/typescript/oxlint.config.ts) to enable the vendored [Effect rules](../templates/typescript/tools/oxlint/anti-slop/effect/).

Turn every Effect rule on by name, since the `strict` preset holds only the rules that are on by default. Generate the list from the patched oxlint after every `@effect/tsgo` upgrade:

```bash
./node_modules/.bin/oxlint -c <(echo '{}') --rules --format=json | node -e '
const rules = JSON.parse(require("fs").readFileSync(0, "utf8"))
  .filter((r) => r.scope === "effecttsgo" && r.category !== "nursery")
  .map((r) => [`effecttsgo/${r.value}`, "error"]);
if (!rules.length) throw new Error("No stable effecttsgo rules found. Check the patched binary.");
console.log(JSON.stringify({ plugins: ["effecttsgo"], options: { typeAware: true }, rules: Object.fromEntries(rules) }, null, 2));
' > oxlint-effect.tmp && mv oxlint-effect.tmp oxlint-effect.json
```

The empty `-c` config keeps the repo's own config out of the listing, since that config may name a rule the upgrade removed. Add `"./oxlint-effect.json"` to `extends` in `oxlint.config.ts`, after the preset. It brings the `effecttsgo` plugin and type-aware mode with it. Rerun the [TypeScript collision proofs](typescript.md#known-collisions) with the installed versions.

Keep the language service entry in `tsconfig.json` with its reports off. The patched `tsc` reports every Effect rule a second time when `diagnostics` is `true`.

```json
{ "compilerOptions": { "plugins": [{ "name": "@effect/language-service", "diagnostics": false }] } }
```

Set rule options such as `namespaceImportPackages` and `allowedUnstableApis` in that entry. Oxlint reads them from there.

An unsupported version makes `effect-tsgo patch` exit 1 with `UnsupportedTargetPackageVersionError`. Stock oxlint then rejects the config with `Unknown plugin: 'effecttsgo'`. Either message means a pin or the `prepare` run is wrong.

## Known collisions

Treat these as candidates to [reproduce locally](gates.md#the-ceiling), not preapproved ledger changes.

| Pair                                                                         | The file that proves it                                                                                                                                       |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `effecttsgo/async-function` and `typescript/promise-function-async`          | A function that returns `Effect.runPromise(...)` fails one rule with `async` and the other without it.                                                        |
| `effecttsgo/prefer-effect-array` and `unicorn/no-array-method-this-argument` | `xs.map(f)` fails the first. `Array.map(xs, f)` from `effect` fails the second.                                                                               |
| `effecttsgo/prefer-namespace-import` and `import/no-namespace`               | Set `namespaceImportPackages: ["effect"]`. `import { Effect } from "effect"` fails the first, and `import * as Option from "effect/Option"` fails the second. |

Effect idioms also trip stock rules. These examples are not collisions. If an idiom matters to the project, review any proposed change under the [ledger policy](../SPECIFICATION.md#lint-ceiling-and-ledger):

- `eslint/no-underscore-dangle` on `_tag`, Effect's discriminant.
- `eslint/new-cap` and `unicorn/throw-new-error` on capitalized calls such as `Schema.Struct(...)` and `Schema.TaggedError<X>()(...)`. Offer `{ "capIsNew": false }` for the first.
- `eslint/max-classes-per-file` on tagged errors and services, several per module.
- `eslint/no-redeclare` on a schema and its type, `const Turn` and `type Turn`.
- `eslint/func-names` on `Effect.gen(function* () {})`.
- `eslint/no-magic-numbers` on inline literals such as `Schedule.recurs(3)`.
- `promise/prefer-await-to-callbacks` and `unicorn/no-array-callback-reference`, which misread Effect combinator callbacks and the `Array` module.
- `typescript/prefer-readonly-parameter-types`, since Effect's types are not deeply readonly.
- `typescript/array-type`. Offer `{ "default": "generic", "readonly": "generic" }`, the style of Effect's own source.
- `import/no-named-export`, `import/group-exports`, `import/exports-last` and `import/prefer-default-export`, since Effect modules export each value by name, inline.
- `effecttsgo/unstable-api-usage` and `effecttsgo/api-stability-leak` on Effect's unstable modules, such as `effect/http`. Offer `allowedUnstableApis` with the modules the repo uses before either rule goes off.

## Bans

A property-only `eslint/no-restricted-properties` entry catches `Effect.runPromise` and `E.runPromise` regardless of the namespace alias. The kit's [ban data](../templates/typescript/tools/bans.ts) uses object/property pairs; extend the rule builder for this case. Cover named imports with `no-restricted-imports` too. Test an unrelated object with the same property name: a property-only rule can be too broad.

Example for a runtime client exporting `start`. This fragment assumes a single restricted property. When combining [bans](typescript.md#bans), restate every other owner's restrictions in each override; do not disable the whole rule.

```jsonc
{
	"rules": {
		"eslint/no-restricted-properties": [
			"error",
			{
				"property": "runPromise",
				"message": "Return the Effect. The entry calls start from src/client/runtime/index.ts.",
			},
		],
	},
	"overrides": [
		{
			"files": ["src/client/runtime/index.ts"],
			"rules": { "eslint/no-restricted-properties": "off" },
		},
	],
}
```

Seed the map with these bans:

| API                                                                                   | Owner                          | Message                                     |
| ------------------------------------------------------------------------------------- | ------------------------------ | ------------------------------------------- |
| `runPromise`, `runFork`, `runSync`, `runCallback`, with their `Exit` and `With` forms | `client/runtime/`              | Return the Effect. The entry calls `start`. |
| `effect/http`                                                                         | `client/http/`                 | Call `request` from the HTTP client.        |
| `effect/FileSystem`, `effect/sql`, `effect/persistence`                               | The client that owns the value | Name the client's read or write function.   |

The `effecttsgo` rules `global-*`, `process-env*`, `node-builtin-import` and `new-promise` already ban the runtime globals everywhere, and each message names the Effect service to use. Give one an owner by turning its rule off in that owner's override.

## Comment check

The [TypeScript comment check](typescript.md#comment-check) rejects both `// oxlint-disable-next-line effecttsgo/<rule>` and `@effect-diagnostics` comments. Scope an owner's API access in the ledger instead.

## Baseline

Effect rules land in the same `oxlint` output with the code `effecttsgo(<rule>)`. The [budget script](../templates/typescript/tools/budget.ts) counts findings outside oxlint's suppressions in `budget.txt`, alongside `typescript(TS…)` codes.

## Check command

The patched `oxlint` reports the Effect rules and the compiler errors in one run, so the check has no `tsc` step. Install with lifecycle scripts on in CI, so `prepare` runs before the check.
