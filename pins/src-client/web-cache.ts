import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import { cacheRootOf, Store, storeLayer } from "#src/client/web-cache/index.ts";
import { type Page, PublicUrl } from "#src/client/web/index.ts";

const [command = ""] = process.argv.slice(2);
const root = Option.getOrThrow(cacheRootOf(process.env));

const pageOf = (url: string, body: Page["body"]): Page => ({
	url: PublicUrl.make(url),
	finalUrl: PublicUrl.make(url),
	title: Option.none(),
	via: "direct",
	caveat: Option.none(),
	body,
});

const pages = [
	pageOf("https://bun.sh/docs/api/http", { _tag: "Markdown", text: "# HTTP\n\nServe it." }),
	pageOf("https://acme.test/papers/report.pdf", {
		_tag: "File",
		bytes: new TextEncoder().encode("%PDF-1"),
		mime: "application/pdf",
		markdown: Option.some("# Report"),
	}),
	pageOf("https://acme.test/dl/data.tar", {
		_tag: "File",
		bytes: new TextEncoder().encode("tar"),
		mime: "application/octet-stream",
		markdown: Option.none(),
	}),
	pageOf("https://acme.test/feed", {
		_tag: "File",
		bytes: new TextEncoder().encode("<x/>"),
		mime: "application/atom+xml",
		markdown: Option.none(),
	}),
];

const save = Effect.flatMap(Store, ({ save: saved }) => Effect.forEach(pages, saved));
const prune = Effect.as(
	Effect.flatMap(Store, ({ prune: pruned }) => pruned),
	["pruned"],
);
const program: Effect.Effect<ReadonlyArray<unknown>, unknown, Store> = command === "save" ? save : prune;
const layer = Layer.provide(storeLayer(root), NodeServices.layer);

for (const line of await Effect.runPromise(program.pipe(Effect.provide(layer)))) {
	console.log(JSON.stringify(line));
}
