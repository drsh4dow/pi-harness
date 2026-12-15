# UI

## Recommended stack

For new [TypeScript](typescript.md) web apps without a specified UI:

- **Already using [Effect](effect.md):** [Effect UI](#effect-ui) with Effect UI Kit and Tailwind CSS v4.
- **Otherwise:** [shadcn/ui on UI SDK](#shadcnui-on-ui-sdk) with React and Tailwind CSS v4.

Keep existing apps on their current stack. [Baseline](gates.md#the-baseline) new lint findings before migration.

## Effect UI

[Effect UI](https://ui.effect.website/) ships in `effect` from 4.2.0. Its APIs are experimental. Flag that at design review and pin the version. For Vite:

```sh
bun add --exact effect@4.2.1
bun add -d --exact vite@8.4.1 tailwindcss@4.3.5 @tailwindcss/vite@4.3.5 eslint-plugin-better-tailwindcss@4.12.0
```

Add `tailwindcss()` from `@tailwindcss/vite` to Vite's plugins. Import `src/index.css` from the browser entry. Define semantic colors instead of exposing the default palette:

```css
@import "tailwindcss";
@theme {
	--color-*: initial;
	--color-action: #3b2f78;
	--color-on-action: #fff;
}
```

- Mount with `BrowserHost` from `effect/ui/html`. Keep the model, messages, pure `update` and view in the feature. Return commands for effects. Test message order with `Story` and interactions with `HtmlPlay`.
- Style `effect/ui/kit` parts once. Expose typed variants, not caller-supplied classes. Use complete utilities (`h.button.class("bg-action text-on-action")`) and state variants like `data-checked:bg-action`. See `node_modules/effect/ai-docs/src/90_ui/11_kit/20_styled-wrappers.ts`.

### Effect UI lint

With [patched Oxlint](effect.md#patch-oxlint), review `allowedExperimentalApis: ["effect/ui"]` in the browser's `@effect/language-service` options. This permits UI use, not leaks from stable exports. Keep UI types out of shared contracts.

`@shadcn/lint` 0.2.5 misses ordinary `.class()` and `.style()` calls. For the browser runtime, merge these [Oxlint settings](../templates/typescript/oxlint.config.ts) and rules instead:

```json
{
	"jsPlugins": ["eslint-plugin-better-tailwindcss"],
	"settings": {
		"better-tailwindcss": {
			"entryPoint": "src/index.css",
			"selectors": [{ "kind": "callee", "name": "^(class|classNames)$", "match": [{ "type": "strings" }] }]
		}
	},
	"rules": {
		"better-tailwindcss/no-unknown-classes": "error",
		"better-tailwindcss/no-concatenated-classes": "error",
		"better-tailwindcss/no-conflicting-classes": "error",
		"better-tailwindcss/no-restricted-classes": [
			"error",
			{
				"restrict": [
					{ "pattern": "\\[[^\\[\\]]+\\][^:]*$", "message": "Use a theme token instead of an arbitrary value." }
				]
			}
		]
	}
}
```

Verify `h.button.attr("type", "button").class("bg-red-500")` fails against this theme and `bg-action` passes. Test `p-[13px]` and interpolated names too. These rules don't enforce component variants or ban inline styles.

## shadcn/ui on UI SDK

This React example uses Vite, `cn` 0.5.2 and `@ui-sdk/core` and `@ui-sdk/react` 0.1.0-beta.24:

```sh
npx shadcn@4.24.1 init --base ui-sdk --template vite --name my-app --preset nova --no-monorepo
```

Other templates: `next`, `start`, `react-router`, `laravel`, `astro`. Without `--preset` and `--no-monorepo`, unattended runs can exit 0 without writing files. Verify `components.json`, `src/components/ui/button.tsx` and the `cn` re-export in `src/lib/utils.ts`.

On Tailwind v3 keep `tailwind-merge`; `cn` requires v4. If switching from `clsx` and `tailwind-merge`, run `npx shadcn@4.24.1 migrate cn`, compare merged classes and commit separately.

### Lint plugin

`@shadcn/lint` 0.2.5 requires Tailwind v4, Node 20.19+ and Oxlint 1.80+ or ESLint 9.30+. Merge into the [kit config](../templates/typescript/oxlint.config.ts) without replacing plugins, rules or overrides. Review narrowings and overrides under the [ledger policy](../SPECIFICATION.md#lint-ceiling-and-ledger):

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

- `layout` allows margin and width. Bare `"error"` rejects all caller classes.
- Match the override to `components.json`'s `ui` alias. Without it, generated `button.tsx` fails `no-arbitrary-values` six times. Get [approval](../SPECIFICATION.md#exceptions-and-suppressions) before adopting it.
- Test `p-[13px]` outside that directory. Expect a suggestion to use `p-3.25`.

ESLint flat config: keep rules and overrides; use `import { plugin as shadcn } from "@shadcn/lint"` and `plugins: { shadcn }`. For Vue or Svelte templates use ESLint with `vue-eslint-parser` or `svelte-eslint-parser`; Oxlint reads only scripts.

## UI properties

[Bombadil](https://github.com/antithesishq/bombadil) tests [optional CI properties](../SPECIFICATION.md#core-and-optional-gates) with random actions. Start with one property per visible durable value. An unfiltered append-only list must never shrink. Compare IDs to detect replacements.

### Build

Add `@antithesishq/bombadil` 0.7.10 to dev dependencies and `properties` to tsconfig `include`. Write `properties/<runtime>.ts` per UI runtime:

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

Compare only visible states: extractors run during reloads. Offer `Wait` while loading or an empty screen can end the run with `no actions available`. The re-export adds default actions and checks for uncaught exceptions, unhandled rejections, console errors and HTTP errors.

### Run and verify

```sh
node_modules/.bin/bombadil browser test --headless --exit-on-violation --time-limit=30s --output-path .bombadil --output-path-overwrite http://localhost:5173 properties/web.ts
```

Ignore `.bombadil` in Git. In CI, start with empty data, wait for the origin and stop the app even on failure. Check exit codes:

- **0** on the app: no violation before timeout.
- **2** on a `file://` page under `properties/fixtures/` breaking one property. The report gives the property, state and `--reproduce` command.
- **1** for other errors.

### A legacy repo

If defaults fail before migration, replace `export *` with `defaultActions` from `@antithesishq/bombadil/browser/defaults` and only passing properties from `@antithesishq/bombadil/browser/defaults/properties`. File each failure with its trace. Restore the property after fixing it.
