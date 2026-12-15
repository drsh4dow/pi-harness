import { expect, test } from "bun:test";

test("the browser bundles the API without the server, provider or agent", async () => {
	const bundle = await Bun.build({ entrypoints: ["packages/web/Reserve.ts"], target: "browser", metafile: true });
	const inputs = Object.keys(bundle.metafile?.inputs ?? {});
	expect(inputs).toContain("packages/domain/Shop.api.ts");
	expect(inputs.filter((path) => /packages\/server\/|@alchemy\.run\/(cloudflare|ai)\//.test(path))).toEqual([]);
});

test("Tailwind finds the Kit button's theme and disabled state", async () => {
	const css = await Bun.$`./node_modules/.bin/tailwindcss -i packages/web/theme.css`.text();
	for (const selector of [".bg-action", ".text-on-action", "[data-disabled]"]) expect(css).toContain(selector);
});
