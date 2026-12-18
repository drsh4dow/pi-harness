import { parseFrontmatter } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Order from "effect/Order";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { agentFileText, markdownFilesIn } from "#src/client/pi/index.ts";
import { attribute, cue } from "./xml.ts";

const describe = Schema.decodeUnknownEffect(Schema.Struct({ description: Schema.NonEmptyString }));

const index = Effect.fn("index")(function* (agentDir: string, kind: "principles" | "playbooks") {
	const dir = `${agentDir}/pstack/${kind}`;
	const files = yield* markdownFilesIn(dir);

	const rows = yield* Effect.forEach(
		files,
		({ path, name }) =>
			Effect.gen(function* () {
				const text = yield* agentFileText(path);
				const { description } = yield* describe(parseFrontmatter(text).frontmatter);
				const when = cue(description);

				return /^[a-z0-9-]+$/u.test(name) && Str.isNonEmpty(when) ? [`${name}: ${when}`] : [];
			}).pipe(Effect.orElseSucceed(() => [])),
		{ concurrency: 16 },
	);

	const entries = Arr.sort(Arr.flatten(rows), Order.String);

	return Arr.isReadonlyArrayNonEmpty(entries)
		? `<${kind} dir="${attribute(dir)}">\n${Arr.join(entries, "\n")}\n</${kind}>`
		: "";
});

export const indexes = (agentDir: string) =>
	Effect.all([index(agentDir, "principles"), index(agentDir, "playbooks")]).pipe(
		Effect.map((parts) => Arr.join(Arr.filter(parts, Str.isNonEmpty), "\n\n")),
	);
