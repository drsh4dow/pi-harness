import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { type Asked, type Run, type TuiRoot, Turn, scenario, scripted } from "#devtools/driver/index.ts";

const watchPrompt = "Watch the gate at ";

const pending = "the gate watch runs";

const woken = "the gate watch woke me after the reload";

const survived = "reload-survived";

const gateOf = (last: string) => Str.slice(watchPrompt.length)(last);

const watchGate = (gate: string) =>
	Turn.Tools({
		calls: [
			{
				name: "watch",
				input: {
					name: "gate",
					command: `echo "slice=$PI_OWNED_WORK_SLICE"; until [ -e ${gate} ]; do sleep 0.2; done; printf '%s-%s\\n' reload survived`,
				},
			},
		],
	});

const reply = ({ last }: Asked) => {
	if (Str.startsWith(watchPrompt)(last)) {
		return watchGate(gateOf(last));
	}

	return Turn.Text({ text: Str.includes(survived)(last) ? woken : pending });
};

const model = scripted({ reply });

const since = (mark: number, wanted: string) => (text: string) => Str.includes(wanted)(Str.slice(mark)(text));

const entered = Effect.fn("entered")(function* (tui: TuiRoot, text: string) {
	const mark = yield* tui.mark;

	yield* tui.write(text);
	yield* tui.press("Enter");

	return mark;
});

const reloaded = Effect.fn("reloaded")(function* (run: Run, tui: TuiRoot) {
	const mark = yield* entered(tui, "/reload");
	const shown = yield* tui.waitFor("the reload to finish", "1 minute", since(mark, "Reloaded keybindings"));
	const said = Str.slice(mark)(shown);

	yield* run.check(
		!Str.includes("changed owned-work's ledger")(said),
		`the reload kept owned-work's ledger and stopped no work (it showed ${Str.takeRight(said, 600)})`,
	);
});

const forbidden = ["<principles", "<playbooks", "<guides>", "<state-file-rules>"];

const promptChecked = Effect.fn("promptChecked")(function* (run: Run, { system }: Asked) {
	const found = Arr.filter(forbidden, (tag) => Str.includes(tag)(system));

	yield* run.check(
		Str.includes("You're my engineering partner.")(system),
		"the reloaded root's request holds SYSTEM.md",
	);
	yield* run.check(Str.includes("<available_skills")(system), "the reloaded root's request lists the skills");
	yield* run.check(
		found.length === 0,
		`the reloaded root's request holds no guides (it holds ${Arr.join(found, ", ")})`,
	);
});

const rootSliceOf = (last: string) =>
	Option.fromNullishOr(/slice=(?<root>pi-ow-[\da-f]+)-watch1\b/u.exec(last)?.groups?.["root"]);

const unitsOf = (rootSlice: string) =>
	`systemctl --user list-units --all --plain --no-legend '${rootSlice}*' | awk '{print $1}'`;

const unitsLive = Effect.fn("unitsLive")(function* (run: Run, rootSlice: string) {
	const live = yield* run.exec(["sh", "-c", unitsOf(rootSlice)]);

	yield* run.say({ liveUnits: live.output });
	yield* run.check(
		Str.includes(`${rootSlice}.service`)(live.output),
		`the running root holds its unit ${rootSlice}.service (units: ${live.output})`,
	);
});

const noUnitsLeft = Effect.fn("noUnitsLeft")(function* (run: Run, rootSlice: string) {
	const listing = unitsOf(rootSlice);
	const poll = `for _ in $(seq 50); do [ -z "$(${listing})" ] && exit 0; sleep 0.2; done; ${listing}; exit 1`;
	const left = yield* run.exec(["sh", "-c", poll]);

	yield* run.check(
		left.code === 0,
		`no systemd unit of ${rootSlice} is left after the TUI exits (left: ${left.output})`,
	);
});

const quit = Effect.fn("quit")(function* (run: Run, tui: TuiRoot) {
	yield* entered(tui, "/quit");

	const code = yield* tui.exited.pipe(Effect.timeoutOption("30 seconds"));

	yield* run.check(Option.contains(code, 0), `the TUI exits 0 on /quit (it exited ${String(Option.getOrNull(code))})`);
});

const reloadedRoot = Effect.fn("reloadedRoot")(function* (run: Run) {
	const fs = yield* FileSystem.FileSystem;
	const tui = yield* run.spawnTui({ name: "reload" });
	const gate = `${tui.project}/gate`;

	yield* tui.waitFor("pi's extensions to start", "1 minute", Str.includes("[Extensions]"));

	const watched = yield* entered(tui, `${watchPrompt}${gate}`);

	yield* tui.waitFor("the gate watch to start", "1 minute", since(watched, pending));
	yield* reloaded(run, tui);

	const opened = yield* tui.mark;

	yield* fs.writeFileString(gate, "open\n");
	yield* tui.waitFor("the wake after the reload", "1 minute", since(opened, woken));

	const { wake, rootSlice } = yield* run.waitFor("the wake request naming the watch's unit", "10 seconds", () =>
		Arr.findFirst(model.asked(), ({ last }) => Str.includes(survived)(last)).pipe(
			Option.flatMap((asked) => Option.map(rootSliceOf(asked.last), (root) => ({ wake: asked, rootSlice: root }))),
		),
	);

	yield* run.say({ wake: wake.last });
	yield* promptChecked(run, wake);
	yield* unitsLive(run, rootSlice);
	yield* quit(run, tui);
	yield* noUnitsLeft(run, rootSlice);
});

scenario({
	env: process.env,
	model: "ultra-a/claude-fable-5-2",
	models: { "ultra-a": model.provider("ultra-a"), "ultra-b": model.provider("ultra-b") },
	play: (run) => Effect.scoped(reloadedRoot(run)),
});
