import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Str from "effect/String";

import type { TuiKey, TuiRequest, TuiRoot } from "#devtools/driver/index.ts";
import { spawnTuiIn } from "#devtools/driver/run/index.ts";
import { type World, layoutOf } from "#devtools/driver/world/index.ts";
import { isAlive, run } from "#devtools/testing/index.ts";
import { openTty } from "./index.ts";
import { plainOf } from "./plain.ts";

const colored =
	"\u001B]0;demo title\u0007\u001B[1;32mready>\u001B[0m\r\n\u001B(Bsha\u001B[2Cabc\r\nlink \u001B]8;;https://x.test\u001B\\here\u001B]8;;\u001B\\\rnext\u001B[3;1Hend\u0007\u0008";

const shown = "ready>\nsha abc\nlink here\nnext\nend";

const fed = (chunks: ReadonlyArray<string>) =>
	Arr.reduce(chunks, { plain: "", rest: "" }, (sofar, chunk) => {
		const { plain, rest } = plainOf({ carried: sofar.rest, chunk });

		return { plain: sofar.plain + plain, rest };
	});

test("terminal output reads as its plain text, however the stream splits it into chunks", () => {
	const splits = Arr.makeBy(colored.length + 1, (at) => [Str.slice(0, at)(colored), Str.slice(at)(colored)]);
	const fedAt = Arr.map([...splits, Str.split(colored, "")], (chunks) => fed(chunks).plain);

	expect(fed([colored])).toEqual({ plain: shown, rest: "" });
	expect(Arr.dedupe(fedAt)).toEqual([shown]);
});

const env = { PATH: Bun.env["PATH"] ?? "", TERM: "xterm-256color" };

const openIn = (folder: string, script: string) =>
	openTty({ argv: ["sh", "-c", script], cwd: folder, env, cols: 80, rows: 24, folder });

const opened = (script: string) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const folder = yield* fs.makeTempDirectoryScoped();
		const tty = yield* openIn(folder, script);

		return { fs, folder, tty };
	});

const interactive = String.raw`printf '\033]0;demo title\007\033[1;32mready>\033[0m\r\n'
IFS= read -r line; printf 'line=[%s]\n' "$line"
IFS= read -r keys; printf '%s' "$keys" | od -An -c | tr -s ' '; echo "keys done"
if IFS= read -r more; then echo "more=[$more]"; else echo "eof seen"; fi
trap 'echo interrupted; exit 7' INT
echo waiting; read -r rest; echo "not interrupted"`;

const after = (mark: number, wanted: string) => (text: string) => Str.includes(wanted)(Str.slice(mark)(text));

test("write, press, mark and waitFor drive a terminal program, and capture and the logs record what it showed", () =>
	run(
		Effect.gen(function* () {
			const { fs, folder, tty } = yield* opened(interactive);

			yield* tty.waitFor("the prompt", "10 seconds", Str.includes("ready>"));

			const typed = yield* tty.mark;

			yield* tty.write("abx");
			yield* tty.press("Backspace");
			yield* tty.press("Enter");
			yield* tty.waitFor("the line", "10 seconds", after(typed, "line=[ab]"));

			const stale = yield* Effect.flip(tty.waitFor("a new prompt", "200 millis", after(typed, "ready>")));
			const pressed = yield* tty.mark;

			const keys: ReadonlyArray<TuiKey> = ["Up", "Down", "Escape", "Enter"];

			yield* Effect.forEach(keys, tty.press);
			yield* tty.waitFor("the keys", "10 seconds", after(pressed, "keys done"));
			yield* tty.press("Ctrl+D");
			yield* tty.waitFor("waiting", "10 seconds", Str.includes("eof seen\nwaiting"));
			yield* tty.press("Ctrl+C");
			yield* tty.waitFor("the interrupt", "10 seconds", Str.includes("interrupted"));

			const code = yield* tty.exited;
			const screen = yield* tty.screen;
			const captured = yield* tty.capture("end");

			const [capturedText, plainLog, rawLog] = yield* Effect.forEach(
				[captured, `${folder}/pty.plain.log`, `${folder}/pty.raw.log`],
				(file) => fs.readFileString(file),
			);

			expect(stale.message).toMatch(
				/^timed out after 0\.2 s waiting for a new prompt; the terminal last showed:\n/u,
			);
			expect(stale.message).toInclude("line=[ab]");
			expect(Str.slice(pressed)(screen)).toInclude("033 [ A 033 [ B 033");
			expect([
				Str.includes("\u001B")(screen),
				Str.includes("\r")(screen),
				Str.includes("demo title")(screen),
			]).toEqual([false, false, false]);
			expect(Str.startsWith("ready>\n")(screen)).toBe(true);
			expect(code).toBe(7);
			expect(captured).toBe(`${folder}/end.screen.txt`);
			expect([capturedText, plainLog]).toEqual([screen, screen]);
			expect(rawLog).toInclude("\u001B]0;demo title\u0007");
		}),
	));

test("waitFor fails as soon as the program exits without showing what it waits for", () =>
	run(
		Effect.gen(function* () {
			const { tty } = yield* opened("echo bye; exit 4");

			const failure = yield* Effect.flip(tty.waitFor("a reply", "1 minute", Str.includes("never")));
			const code = yield* tty.exited;

			expect(failure.message).toMatch(/^sh exited 4 before a reply; the terminal last showed:\nbye\n$/u);
			expect(code).toBe(4);
		}),
	));

test("waitFor reports a failure to record the output, not a missing match", () =>
	run(
		Effect.gen(function* () {
			const { tty } = yield* opened("mkdir pty.raw.log; echo done");

			const failure = yield* Effect.flip(tty.waitFor("done", "10 seconds", Str.includes("done")));

			expect(failure.message).toMatch(/^could not record the terminal output: .*\/pty\.raw\.log/u);
		}),
	));

test("waitFor waits out the caller's deadline for output still being recorded after the program exits", () =>
	run(
		Effect.gen(function* () {
			const { fs, folder, tty } = yield* opened("mkfifo pty.raw.log; echo done");

			yield* tty.exited;

			const failure = yield* Effect.flip(tty.waitFor("done", "3 seconds", Str.includes("done")));

			yield* fs.open(`${folder}/pty.raw.log`, { flag: "r+" });

			const screen = yield* tty.waitFor("done", "10 seconds", Str.includes("done"));

			expect(failure.message).toMatch(/^timed out after 3 s waiting for done; /u);
			expect(screen).toBe("done\n");
		}),
	));

const pidOf = (screen: string) => Number(/pid (?<pid>\d+)/u.exec(screen)?.groups?.["pid"]);

const started = (script: string) =>
	Effect.gen(function* () {
		const { tty } = yield* opened(`${script}; echo "pid $$"; while :; do read -r line; done`);

		const screen = yield* tty.waitFor("the pid", "10 seconds", Str.includes("pid "));

		return { tty, pid: pidOf(screen) };
	});

test("close stops the program with SIGTERM and returns its exit code", () =>
	run(
		Effect.gen(function* () {
			const { tty, pid } = yield* started("true");

			const code = yield* tty.close;

			expect(code).toBe(143);
			expect(isAlive(pid)).toBe(false);
		}),
	));

test(
	"closing the scope kills a program that ignores SIGTERM",
	() =>
		run(
			Effect.gen(function* () {
				const { pid } = yield* Effect.scoped(started("trap '' TERM"));

				expect(isAlive(pid)).toBe(false);
			}),
		),
	{ timeout: 20_000 },
);

test("closing the scope records what the program prints as it stops", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const folder = yield* fs.makeTempDirectoryScoped();

			yield* Effect.scoped(
				Effect.gen(function* () {
					const tty = yield* openIn(
						folder,
						"trap 'echo stopping; exit 3' TERM; echo ready; while :; do read -r line; done",
					);

					yield* tty.waitFor("ready", "10 seconds", Str.includes("ready"));
				}),
			);

			const logs = yield* Effect.forEach([`${folder}/pty.plain.log`, `${folder}/pty.raw.log`], (file) =>
				fs.readFileString(file),
			);

			expect(Arr.map(logs, Str.includes("stopping"))).toEqual([true, true]);
		}),
	));

const fakePi = `#!/bin/sh
printf 'cwd=%s\\nagent=%s\\nterm=%s mark=%s\\nargs=%s\\n' "$PWD" "$PI_CODING_AGENT_DIR" "$TERM" "$MARK" "$*"
read -r line
`;

const fakeWorld = Effect.gen(function* () {
	const fs = yield* FileSystem.FileSystem;
	const tmp = yield* fs.makeTempDirectoryScoped();
	const layout = layoutOf({ tmp, name: "fake", stamp: "20260514-101010", pid: 42, tag: "0abc12" });

	yield* Effect.forEach([layout.bin, layout.agent, layout.project], (dir) =>
		fs.makeDirectory(dir, { recursive: true }),
	);
	yield* fs.writeFileString(`${layout.bin}/pi`, fakePi, { mode: 0o755 });
	yield* fs.writeFileString(`${layout.agent}/settings.json`, "{}");
	yield* fs.writeFileString(`${layout.agent}/auth.json`, "{}");

	return {
		layout,
		agentDir: tmp,
		env: { PATH: Bun.env["PATH"] ?? "", HOME: layout.home, TERM: "dumb" },
		pi: { version: "0.0.0", path: `${layout.bin}/pi` },
		exec: () => Effect.die("unused"),
	} satisfies World;
});

const shownBy = (tui: TuiRoot) =>
	Effect.map(tui.screen, (screen) => Arr.filter(Str.split(screen, "\n"), Str.isNonEmpty));

test("run.spawnTui starts the run's pi in a terminal, in its own project, sessions and logs under <run>/pis/<name>", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const world = yield* fakeWorld;
			const pis = `${world.layout.folder}/pis/a`;
			const spawnTui = yield* spawnTuiIn(world, "a/b");
			const tui = yield* spawnTui({ name: "a", env: { MARK: "m" }, args: ["--extra"] });

			yield* tui.waitFor("the fake pi", "10 seconds", Str.includes("args="));

			const lines = yield* shownBy(tui);
			const logged = yield* fs.exists(`${pis}/pty.raw.log`);

			expect(lines).toEqual([
				`cwd=${pis}/project`,
				`agent=${world.layout.agent}`,
				"term=xterm-256color mark=m",
				`args=--model a/b --session-dir ${pis}/sessions --extra`,
			]);
			expect([tui.project, tui.sessions]).toEqual([`${pis}/project`, `${pis}/sessions`]);
			expect(logged).toBe(true);
		}),
	));

test("run.spawnTui can share the run's project and give its pi its own model and providers, until its scope closes", () =>
	run(
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const world = yield* fakeWorld;
			const pis = `${world.layout.folder}/pis/b`;
			const spawnTui = yield* spawnTuiIn(world, "a/b");

			const shownThen = yield* Effect.scoped(
				Effect.gen(function* () {
					const request: TuiRequest = {
						name: "b",
						model: "c/d",
						shareProject: true,
						providers: { fake: { baseUrl: "http://fake" } },
					};

					const tui = yield* spawnTui(request);

					yield* tui.waitFor("the fake pi", "10 seconds", Str.includes("args="));

					return yield* shownBy(tui);
				}),
			);

			const models = yield* fs.readFileString(`${pis}/agent/models.json`);
			const authLeft = yield* fs.exists(`${pis}/agent/auth.json`);

			expect(shownThen).toEqual([
				`cwd=${world.layout.project}`,
				`agent=${pis}/agent`,
				"term=xterm-256color mark=",
				`args=--model c/d --session-dir ${pis}/sessions`,
			]);
			expect(models).toInclude('"baseUrl": "http://fake"');
			expect(authLeft).toBe(false);
		}),
	));
