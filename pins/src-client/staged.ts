import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import { Design, PiCli, piCliLayer, readStagedBrief, type StagedBrief, unwrapMessage } from "#src/client/pi/index.ts";

const [command = "", dir = ""] = process.argv.slice(2);

const ownerBrief: StagedBrief = {
	role: "owner",
	goal: "Cap the retries.",
	state: Option.some("/state/work"),
	facts: Option.some("Build with make."),
	destinationFile: Option.none(),
	sharedDocuments: ["/repo/GLOSSARY.md"],
	instructions: Option.some("Review."),
	ownerRules: Option.some("Push only to work branches."),
	design: Design.cases.Sketch.make({ path: "/state/work/sketch.md" }),
	stepsFile: "/sessions/owner.steps.md",
};

const leafBrief: StagedBrief = {
	role: "leaf",
	goal: "Find the bug.",
	state: Option.none(),
	facts: Option.none(),
	destinationFile: Option.some("/state/answer.md"),
	sharedDocuments: [],
	instructions: Option.none(),
	review: { pr: "acme/widgets#42", head: "abc123" },
	allowPublish: false,
};

const owner = {
	session: { id: "owner-1", cwd: "/repo", dir },
	name: "owner one",
	message: "Own the retry cap.\n",
	model: { provider: "ent", id: "claude-opus-5-5" },
	thinking: Option.some("high"),
	readOnly: false,
	brief: ownerBrief,
};

const leaf = {
	session: { id: "leaf-2", cwd: "/repo", dir },
	name: "leaf",
	message: "Find the bug.",
	model: { provider: "openai", id: "gpt-6" },
	thinking: Option.none(),
	readOnly: true,
	brief: leafBrief,
};

const launched = Effect.gen(function* () {
	const pi = yield* PiCli;
	const argv = [yield* pi.launch(owner), yield* pi.launch(leaf)];

	if (command === "release") {
		yield* pi.release;
	}

	return argv;
});

const read = Effect.gen(function* () {
	const brief = yield* readStagedBrief(owner.session);
	const wrapped = `<file name="${dir}/owner-1.message">\nOwn it.\n</file>\n`;

	return [brief, unwrapMessage(owner.session)(wrapped), unwrapMessage(owner.session)("Own it.")];
});

const program: Effect.Effect<ReadonlyArray<unknown>, unknown, PiCli | FileSystem.FileSystem> = command === "read"
	? read
	: launched;
const layer = Layer.provideMerge(piCliLayer(["/agent/extensions/owned-work/index.ts"]), NodeServices.layer);

for (const line of await Effect.runPromise(program.pipe(Effect.provide(layer)))) {
	console.log(JSON.stringify(line));
}
