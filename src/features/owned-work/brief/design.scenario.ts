import type { SessionEntry } from "@earendil-works/pi-coding-agent";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { entryKind } from "#src/features/owned-work/recorded.ts";
import { type Session, scenario } from "#tools/driver/index.ts";

const model = "ultra-a/claude-fable-5-2";

const Started = Schema.Struct({
	type: Schema.Literal("custom"),
	customType: Schema.Literal(entryKind),
	data: Schema.Struct({
		type: Schema.Literal("delegate-started"),
		handle: Schema.String,
		name: Schema.String,
		child_session_id: Schema.String,
	}),
});

const Outcome = Schema.Struct({ status: Schema.String, text: Schema.optionalKey(Schema.String) });

const Wake = Schema.Struct({
	type: Schema.Literal("custom_message"),
	customType: Schema.Literal(entryKind),
	details: Schema.Struct({ ref: Schema.String, outcome: Outcome }),
});

const decodeStarted = Schema.decodeUnknownOption(Started);

const decodeWake = Schema.decodeUnknownOption(Wake);

const startedIn = (parent: Session, name: string) =>
	Arr.findFirst(parent.entries, (entry: SessionEntry) =>
		Option.filter(decodeStarted(entry), ({ data }) => data.name === name),
	);

const childOf = (parent: Session, name: string, delegates: ReadonlyArray<Session>) =>
	Option.flatMap(startedIn(parent, name), ({ data }) =>
		Arr.findFirst(delegates, ({ id }) => id === data.child_session_id),
	);

const wakeOf = (parent: Session, name: string) =>
	Option.flatMap(startedIn(parent, name), ({ data }) =>
		Arr.findFirst(parent.entries, (entry) =>
			Option.filter(decodeWake(entry), ({ details }) => details.ref === data.handle),
		),
	);

interface DelegateAsked {
	readonly child: string;
	readonly role: string;
	readonly design: string;
	readonly task: string;
}

const ownerTask = ({ child, role, design, task }: DelegateAsked) =>
	Arr.join(
		[
			"This run tests how a design reaches each owner, so do nothing else: read no files, run no playbook or skill.",
			`Use the delegate tool once to start one ${role} named "${child}" with model ${model}${design}. Its message is exactly the text between the lines BEGIN ${child} and END ${child}.`,
			`BEGIN ${child}`,
			task,
			`END ${child}`,
			"Then end your turn. When its result wakes you, reply with that result alone.",
		],
		"\n",
	);

const runnerTask = "Run the bash command `echo $PI_OWNED_WORK_LEVEL`, then reply with its output alone.";

const ownDesignTask = Arr.join(
	[
		"Read no skill: start the runner this message names and nothing else.",
		ownerTask({ child: "runner", role: "leaf", design: "", task: runnerTask }),
	],
	"\n",
);

const request = (sketch: string) =>
	Arr.join(
		[
			'Name the goal "Prove an owner handed its own design starts leaves" in your delegate calls.',
			"This run tests how a design reaches each owner, so do nothing else: read no files, run no playbook or skill.",
			`In one turn, use the delegate tool twice with model ${model}. Start an owner named "sketched" with design ${sketch}, whose message is exactly "Reply with the single word ok.". Start an owner named "own design" with design yours, whose message is exactly the text between the lines BEGIN own design and END own design.`,
			"BEGIN own design",
			ownDesignTask,
			"END own design",
			"Then end your turn. When both results wake you, reply with them alone.",
		],
		"\n",
	);

const sketchOf = (home: string) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const sketch = `${home}/design/rationale.md`;

		yield* fs.makeDirectory(`${home}/design`, { recursive: true });
		yield* fs.writeFileString(sketch, "# Design scenario\n\n## Synthesis decision\n\nBase: the only candidate.\n");

		return sketch;
	});

const sentAll = (session: Session, text: string) =>
	Arr.isReadonlyArrayNonEmpty(session.requests) && Arr.every(session.requests, Str.includes(text));

scenario({
	env: process.env,
	model,
	play: (run) =>
		Effect.gen(function* () {
			const sketch = yield* sketchOf(run.home);

			yield* run.root.prompt(request(sketch));

			const { sketched, ownDesign, wake } = yield* run.waitFor(
				"the own-design owner's wake from its runner",
				"10 minutes",
				({ root, delegates }) =>
					Option.flatMap(childOf(root, "sketched", delegates), (found) =>
						Option.flatMap(childOf(root, "own design", delegates), (own) =>
							Option.map(wakeOf(own, "runner"), (woke) => ({ sketched: found, ownDesign: own, wake: woke })),
						),
					),
			);

			const answer = Str.trim(wake.details.outcome.text ?? "");

			yield* run.say(wake.details);
			yield* run.check(
				sentAll(sketched, `Build to the sketch ${sketch}.`),
				`every request of the sketched owner says to build to the sketch ${sketch}`,
			);
			yield* run.check(
				sentAll(
					ownDesign,
					"Your design is yours to settle as you build. Run the `architect` skill first for a one-way-door shape (a schema, a wire format, or an interface another slice builds on) or when your task asks for it.",
				),
				"every request of the own-design owner says its design is its own, with architect for a one-way door or when its task asks",
			);
			yield* run.check(
				wake.details.outcome.status === "done" && answer === "3",
				`the own-design owner's wake records its runner done at level 3 (it settled ${wake.details.outcome.status} with ${answer})`,
			);
		}),
});
