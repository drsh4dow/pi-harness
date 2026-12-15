# UI

These examples extend the [TypeScript kit](typescript.md) for a web UI. Reference versions: shadcn CLI 4.24.1, `@ui-sdk/core` and `@ui-sdk/react` 0.1.0-beta.24, `cn` 0.5.2, `@shadcn/lint` 0.2.5 under oxlint 1.96.0 and ESLint 10.16.0, and Bombadil 0.7.10 with React and Vite.

## Recommended stack

For a new app, consider shadcn/ui on UI SDK, `cn` for class merging, and `@shadcn/lint` as the [lint plugin](#lint-plugin). UI SDK is in beta at these versions. This is a stack choice, not a Dunst requirement.

Set it up with the repo's package runner, `npx`, `bunx` or `pnpm dlx`:

```sh
npx shadcn@4.24.1 init --base ui-sdk --template vite --name my-app --preset nova --no-monorepo
```

`--template` takes `next`, `start`, `vite`, `react-router`, `laravel` or `astro`. Without `--preset` and `--no-monorepo` the CLI asks a question, and with no terminal to answer it exits 0 having made nothing. It writes `components.json`, `src/components/ui/button.tsx` and `src/lib/utils.ts`, which already re-exports `cn` from the `cn` package.

For an existing app, keep the component library and its base to preserve what users see. On Tailwind v4, include `@shadcn/lint` findings in the [baseline](gates.md#the-baseline). Consider class merging separately: `npx shadcn@4.24.1 migrate cn` replaces `clsx` plus `tailwind-merge` with `cn` and rewrites the helper to `export { cn } from "cn"`. Compare merged classes before committing that change on its own. On Tailwind v3, keep `tailwind-merge`; `cn` supports v4 only.

## Lint plugin

`@shadcn/lint` checks Tailwind classes against the repo's components and theme. It needs Tailwind v4, Node 20.19 or later, and oxlint 1.80 or ESLint 9.30 or later. Merge the following settings into the [existing config](../templates/typescript/oxlint.config.ts) rather than replacing its plugins, rules or overrides. The example includes a narrowing and component-specific overrides to review under the [ledger policy](../SPECIFICATION.md#lint-ceiling-and-ledger):

```ts
import { defineConfig } from "oxlint";

export default defineConfig({
	jsPlugins: ["@shadcn/lint"],
	rules: {
		"shadcn/no-restyle": ["error", { allow: ["layout"] }],
		"shadcn/no-raw-colors": "error",
		"shadcn/no-arbitrary-values": "error",
		"shadcn/no-inline-styles": "error",
		"shadcn/no-unknown-classes": "error",
		"shadcn/require-static-classes": "error",
	},
	overrides: [
		{
			files: ["src/components/ui/**"],
			rules: {
				"shadcn/no-restyle": "off",
				"shadcn/no-arbitrary-values": "off",
				"shadcn/require-static-classes": "off",
			},
		},
	],
});
```

- `allow: ["layout"]` lets a page set margin and width on a component. A bare `"error"` rejects every class on one.
- The override is the plugin's own setup for the component directory, the `ui` alias of `components.json`, where components style themselves. Review this path-specific override under the [exception policy](../SPECIFICATION.md#exceptions-and-suppressions) before using it. Without it, the `button.tsx` that `init` writes fails `no-arbitrary-values` six times.
- ESLint takes the same rules and override in a flat config, with `import { plugin as shadcn } from "@shadcn/lint"` under `plugins: { shadcn }`.
- Oxlint reads only the script blocks of `.vue` and `.svelte` files. For those templates, lint with ESLint and `vue-eslint-parser` or `svelte-eslint-parser`.
- Each message names the fix, such as `"p-[13px]" hardcodes an off-token value. Use "p-3.25" instead`.

## UI properties

For the [optional CI gate](../SPECIFICATION.md#core-and-optional-gates), [Bombadil](https://github.com/antithesishq/bombadil) drives the running app with random actions and fails when a property stops holding. Its `terminal` driver is experimental.

Start with one property per durable value the UI shows. State what should hold across visible states. For example, on an append-only, unfiltered list, the number of notes should never decrease. Counting rows would not detect one note replacing another: compare identities if that matters.

### Build

Install `@antithesishq/bombadil` as a dev dependency. Write one specification per UI runtime at `properties/<runtime>.ts`, and add `properties` to the tsconfig `include` so the ceiling covers it:

```ts
import { actions, always } from "@antithesishq/bombadil";
import { extract } from "@antithesishq/bombadil/browser";

const listShown = extract((state) => state.document.querySelector("main ul") !== null);
const noteCount = extract((state) => state.document.querySelectorAll("main li").length);

const notesAreNeverLost = always(() => {
	const shownBefore = listShown.current;
	const countBefore = noteCount.current;

	return always(() => !shownBefore || !listShown.current || noteCount.current >= countBefore);
});

const waitWhileLoading = actions(() => {
	if (listShown.current) {
		return [];
	}

	return ["Wait"];
});

export { notesAreNeverLost, waitWhileLoading };

export * from "@antithesishq/bombadil/browser/defaults";
```

- Import `extract` from `@antithesishq/bombadil/browser`, which types `state`. Import `actions`, `always`, `eventually`, `now` and `next` from `@antithesishq/bombadil`.
- The last line adds Bombadil's own actions and its four default properties: `noUncaughtExceptions`, `noUnhandledPromiseRejections`, `noConsoleErrors` and `noHttpErrorCodes`.
- An extractor runs in every state, the loading state included. Guard each property with a cell that says its value is on screen, or the property fails on the first reload.
- Export an action that returns `["Wait"]` while the app loads. Without it, a state with nothing to click ends the run with `Error: no actions available` and exit 1.

Run the installed binary against the app:

```sh
node_modules/.bin/bombadil browser test --headless --exit-on-violation --time-limit=30s --output-path .bombadil --output-path-overwrite http://localhost:5173 properties/web.ts
```

The run exits 0 at the time limit, 2 on a violation and 1 on any other error. On a violation it prints the property, the state that broke it, and a `--reproduce` command for the trace under `.bombadil`. Add `.bombadil` to `.gitignore`.

The fixture is a static page that breaks one property, since Bombadil takes a `file://` origin. Keep it under `properties/fixtures/`.

In CI, start the app on empty data, wait for the origin to answer, run Bombadil and stop the app even on failure. Expect exit 0 on the app and 2 on the fixture.

### A legacy repo

Where a default property fails on the untouched app, replace the `export *` line with `defaultActions` from `@antithesishq/bombadil/browser/defaults` and the names that hold from `@antithesishq/bombadil/browser/defaults/properties`. Keep each pre-existing failure and its trace in a bug report and reinstate the property when the app satisfies it.
