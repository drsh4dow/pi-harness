import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import {
	type Run,
	type Session,
	Turn,
	delegatesStarted,
	jobsSettled,
	scenario,
	scripted,
	wakesWith,
} from "#devtools/driver/index.ts";

const model = "local/driver";
const start = "Prepare a red background declaration in theme.css. Ask for the property and value separately.";
const amend = "Change the value to blue. Keep the property assignment.";
const red = "Return the CSS value for red.";
const blue = "Return the CSS value for blue.";
const property = "Return the CSS property that sets the background colour.";

const delegate = (name: string, message: string) =>
	Turn.Tools({ calls: [{ name: "delegate", input: { name, message, model, group: "background" } }] });

const blocked = (gate: string) =>
	Turn.Tools({
		calls: [{ name: "bash", input: { command: `until [ -e ~/${gate} ]; do sleep 0.1; done; echo ${gate}` } }],
	});

const Member = Schema.Struct({
	ref: Schema.String,
	session: Schema.String,
	outcome: Schema.Struct({ status: Schema.Literal("done"), text: Schema.String }),
});

const Background = Schema.Struct({
	ref: Schema.Literal("group-2"),
	outcome: Schema.Struct({ status: Schema.Literal("settled"), members: Schema.Array(Member) }),
});

const backgroundOf = Schema.decodeUnknownOption(Schema.fromJsonString(Background));
const wakes = wakesWith(Schema.Struct({ ref: Schema.String }));

const integrate = ({ outcome: { members } }: typeof Background.Type) => {
	const textOf = (ref: string) =>
		Arr.findFirst(members, (member) => member.ref === ref).pipe(
			Option.map(({ outcome }) => outcome.text),
			Option.getOrNull,
		);

	const key = textOf("delegate-3");
	const value = textOf("delegate-4");

	if (key !== "background-color" || value !== "blue") {
		return Turn.Text({ text: "The current assignments did not deliver the requested declaration." });
	}

	return Turn.Tools({ calls: [{ name: "write", input: { path: "theme.css", content: `${key}: ${value};\n` } }] });
};

const parent = (last: string) => {
	if (last === start) {
		return delegate("value", red);
	}

	if (Str.startsWith('{"ref":"delegate-1"')(last)) {
		return delegate("property", property);
	}

	if (last === amend) {
		return blocked("cancel-ready");
	}

	if (Str.trim(last) === "cancel-ready") {
		return Turn.Tools({ calls: [{ name: "cancel", input: { of: [{ ref: "delegate-1" }] } }] });
	}

	if (last === '{"results":[]}') {
		return delegate("value", blue);
	}

	return Option.match(backgroundOf(last), { onSome: integrate, onNone: () => Turn.Text({ text: "Noted." }) });
};

const script = scripted({
	reply: ({ task, turn, last }) => {
		if (task === red) {
			return turn === 0 ? blocked("red-ready") : Turn.Text({ text: "red" });
		}

		if (task === property) {
			return turn === 0 ? blocked("property-ready") : Turn.Text({ text: "background-color" });
		}

		return task === blue ? Turn.Text({ text: "blue" }) : parent(last);
	},
});

const received = (message: string) => Arr.some(script.asked(), ({ last }) => last === message);

const amendWhileRunning = Effect.fn("amendWhileRunning")(function* (run: Run) {
	const fs = yield* FileSystem.FileSystem;

	yield* run.root.prompt(start, "1 minute");
	yield* run.waitFor("both original assignments in flight", "1 minute", () =>
		Option.liftPredicate(received(red) && received(property), Boolean),
	);

	const prompt = yield* Effect.forkChild(run.root.prompt(amend, "1 minute"));

	yield* run.waitFor("the amendment before red finishes", "10 seconds", () =>
		Option.liftPredicate(received(amend), Boolean),
	);
	yield* fs.writeFileString(`${run.home}/red-ready`, "");

	const stale = yield* run.waitFor("red settled before cancellation", "30 seconds", ({ root }) =>
		Arr.findFirst(jobsSettled(root.entries), ({ data }) => data.handle === "delegate-1"),
	);

	yield* run.say(stale.data);
	yield* run.check(stale.data.outcome.text === "red", "the superseded worker finished with red");
	yield* fs.writeFileString(`${run.home}/cancel-ready`, "");
	yield* Fiber.join(prompt);
	yield* run.waitFor("blue in a fresh assignment", "1 minute", () => Option.liftPredicate(received(blue), Boolean));
	yield* fs.writeFileString(`${run.home}/property-ready`, "");
});

const writesIn = (entries: Session["entries"]) =>
	Arr.filter(
		entries,
		(entry) => entry.type === "message" && entry.message.role === "toolResult" && entry.message.toolName === "write",
	);

const checkDelivery = Effect.fn("checkDelivery")(function* (run: Run) {
	const entries = yield* run.waitFor("the primary's write after the group wake", "1 minute", ({ root }) =>
		Option.liftPredicate(root.entries, (seen) => writesIn(seen).length > 0),
	);

	const starts = delegatesStarted(entries);
	const settled = jobsSettled(entries);
	const deliveries = wakes(entries);
	const replies = Arr.getSomes(Arr.map(script.asked(), ({ last }) => backgroundOf(last)));
	const members = Arr.flatMap(replies, ({ outcome }) => outcome.members);

	yield* run.say({ starts: Arr.map(starts, ({ data }) => data), members });
	yield* run.check(
		starts.length === 3 && new Set(Arr.map(starts, ({ data }) => data.child_session_id)).size === 3,
		"the primary replaced only the value worker in a fresh session",
	);
	yield* run.check(
		deliveries.length === 1 &&
			replies.length === 1 &&
			members.length === 3 &&
			settled.length === 4 &&
			Arr.every(starts, ({ data }) =>
				Arr.some(members, (member) => member.ref === data.handle && member.session === data.child_session_id),
			),
		"one group wake delivered each original result and the replacement once",
	);

	const writes = writesIn(entries);
	const fs = yield* FileSystem.FileSystem;
	const project = yield* run.exec(["pwd"]);
	const file = yield* fs.readFileString(`${Str.trim(project.output)}/theme.css`);

	yield* run.say({ writes: writes.length, file });
	yield* run.check(
		writes.length === 1 && file === "background-color: blue;\n",
		"only the current value reached theme.css",
	);
});

scenario({
	env: process.env,
	rootEnv: { PI_OFFLINE: "1" },
	model,
	models: {
		local: { ...script.provider("local"), api: "anthropic-messages", apiKey: "scripted", models: [{ id: "driver" }] },
	},
	play: (run) => Effect.andThen(amendWhileRunning(run), checkDelivery(run)),
});
