# UI

The dunstify reference for a repo with a web UI. Checked on 2026-12-04 with the shadcn CLI 4.24.1, `@ui-sdk/core` and `@ui-sdk/react` 0.1.0-beta.24, `cn` 0.5.2, `@shadcn/lint` 0.2.5 under oxlint 1.96.0 and ESLint 10.16.0, and Bombadil 0.7.10 with a React and Vite app under the TypeScript ceiling.

## Recommended stack

The stack is shadcn/ui on UI SDK, `cn` for class merging, and `@shadcn/lint` as the [lint plugin](#lint-plugin). UI SDK is in beta, and the stop says so beside the pick.

Set it up with the repo's package runner, `npx`, `bunx` or `pnpm dlx`:

```sh
npx shadcn@latest init --base ui-sdk --template <template> --name <project> --preset nova --no-monorepo
```

`--template` takes `next`, `start`, `vite`, `react-router`, `laravel` or `astro`. Without `--preset` and `--no-monorepo` the CLI asks a question, and with no terminal to answer it exits 0 having made nothing. It writes `components.json`, `src/components/ui/button.tsx` and `src/lib/utils.ts`, which already re-exports `cn` from the `cn` package.

- **Create.** When the prompt leaves the UI stack open, the stack scout takes this stack and the stop shows it as the pick. A UI stack the prompt names wins.
- **Migrate.** The component library and its base stay, since a swap changes what users see. On a repo already on Tailwind v4, `@shadcn/lint` joins the Lint ceiling, and its violations go in the baseline. On Tailwind v4 the stop also proposes the `cn` swap as one item. `npx shadcn@latest migrate cn` replaces `clsx` plus `tailwind-merge` with `cn`, a drop-in with the same output, and rewrites the `cn` helper to `export { cn } from "cn"`. Once the user approves it, the baseline builder runs it as its own commit before it records the baseline. On Tailwind v3, `tailwind-merge` stays, since `cn` supports Tailwind v4 only.

## Lint plugin

`@shadcn/lint` checks Tailwind classes against the repo's components and theme. It needs Tailwind v4, Node 20.19 or later, and oxlint 1.80 or ESLint 9.30 or later. Its six rules all go on at error:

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
- The override is the plugin's own setup for the component directory, the `ui` alias of `components.json`, where components style themselves. Record it in the ledger with that reason. Without it, the `button.tsx` that `init` writes fails `no-arbitrary-values` six times.
- ESLint takes the same rules and override in a flat config, with `import { plugin as shadcn } from "@shadcn/lint"` under `plugins: { shadcn }`.
- Oxlint reads only the script blocks of `.vue` and `.svelte` files. For those templates, lint with ESLint and `vue-eslint-parser` or `svelte-eslint-parser`.
- Each message names the fix, such as `"p-[13px]" hardcodes an off-token value. Use "p-3.25" instead`, so the gate builder quotes it as is.

## UI properties

The optional UI properties gate. [Bombadil](https://github.com/antithesishq/bombadil) drives the running app with random actions and fails when a property stops holding. It runs in CI only, never in the check or the gates command.

Bombadil's `terminal` driver is marked experimental. For a terminal UI, the stop lists building on it as a pick.

### At the stop

Under the layout map, the root lists one **property** per durable value the UI shows. A property is a sentence that holds in every state, such as "a note the list has shown stays shown". The user approves the properties with the design.

For a legacy repo, have a gate scout run the default properties on the untouched app before you send the design. The stop then proposes three things: the properties, the default properties that fail today with their traces, and the `cn` swap.

### Build

A gate builder builds the gate on its own branch.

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

Run it against the running app:

```sh
bombadil browser test --headless --exit-on-violation --time-limit=30s --output-path .bombadil --output-path-overwrite http://localhost:5173 properties/web.ts
```

The run exits 0 at the time limit, 2 on a violation and 1 on any other error. On a violation it prints the property, the state that broke it, and a `--reproduce` command for the trace under `.bombadil`. Add `.bombadil` to `.gitignore`.

The fixture is a static page that breaks one property, since Bombadil takes a `file://` origin. Keep it under `properties/fixtures/`.

The CI job starts the app on empty data, waits for the origin to answer, runs the property run, and stops what it started. It also runs Bombadil on the fixture and expects exit 2.

Done when the run exits 0 on the app and 2 on the fixture.

### A legacy repo

Where a default property fails on the untouched app, replace the `export *` line with `defaultActions` from `@antithesishq/bombadil/browser/defaults` and the names that hold from `@antithesishq/bombadil/browser/defaults/properties`. The hand back lists each dropped property with its trace. It goes back into the specification once the app holds it.
