import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { command, save } from "#devtools/guide-routing/commands.ts";
import { type Case, type Finding, type Run, fail, inspect } from "#devtools/guide-routing/contract.ts";

const policy = `<!doctype html><meta http-equiv="Content-Security-Policy"
    content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:">`;

const probe = `
<script>
addEventListener("pageshow", () => {
    const visible = () => document.body.innerText.slice(0, 3000);
    const record = data => {
        const output = document.createElement("pre");
        output.id = "replay";
        output.textContent = encodeURIComponent(JSON.stringify(data));
        document.body.replaceChildren(output);
    };
    if (window.name) {
        record({...JSON.parse(window.name), reload: visible()});
        return;
    }

    const states = {initial: visible()};
    const steps = [
        ["hold", /hold|reserve/i], ["cancel", /cancel/i], ["pay", /pay|payment|callback/i]
    ];
    const next = () => {
        if (!steps.length) {
            window.name = JSON.stringify(states);
            location.reload();
            return;
        }
        const [step, pattern] = steps.shift();
        const controls = document.querySelectorAll("button, [role=button], input[type=button]");
        const control = [...controls].find(element =>
            !element.disabled && !element.hasAttribute("aria-pressed") && element.getClientRects().length &&
            (step === "cancel" || !/cancel/i.test(element.innerText || element.value)) &&
            pattern.test(element.innerText || element.value));
        if (!control && step === "hold") return next();
        if (!control) return record({...states, missing: step});
        control.click();
        scheduler.postTask(() => {
            states[step] = visible();
            next();
        });
    };
    next();
});
</script>
`;

const statesJson = Schema.fromJsonString(Schema.Record(Schema.String, Schema.String));

const decodeStates = Schema.decodeEffect(Schema.StringFromUriComponent.pipe(Schema.decodeTo(statesJson)));

const encodeArgs = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

const replay = Effect.fn("replay")(function* (run: Run, source: string) {
	const fs = yield* FileSystem.FileSystem;
	const cwd = yield* fs.makeTempDirectoryScoped({ directory: run.env["TMPDIR"] });
	const path = yield* Path.Path;
	const page = `${cwd}/seat.html`;
	const url = yield* path.toFileUrl(page);

	yield* fs.writeFileString(page, policy + source + probe);

	const { PATH = "/usr/bin" } = run.env;
	const browser = Bun.which("google-chrome", { PATH }) ?? "chromium";

	const { code, stdout, stderr } = yield* command(
		run,
		[
			browser,
			"--headless",
			"--disable-background-networking",
			"--disable-sync",
			"--no-first-run",
			"--no-proxy-server",
			"--host-resolver-rules=MAP * ~NOTFOUND",
			`--user-data-dir=${cwd}/profile`,
			"--virtual-time-budget=5000",
			"--dump-dom",
			url.href,
		],
		{ cwd, env: { HOME: cwd, TMPDIR: cwd, XDG_RUNTIME_DIR: cwd, PATH }, timeout: 20 },
	);

	if (code !== 0) {
		return [fail(`E3 replay failed: ${browser} exited with code ${code}: ${Str.takeRight(600)(stderr)}`)];
	}

	const encoded = /<pre id="replay">(?<data>[^<]+)<\/pre>/u.exec(stdout)?.groups?.["data"];

	if (encoded === undefined) {
		return [inspect("no browser replay; verify hold, cancel, late payment and reload")];
	}

	const states = yield* decodeStates(encoded);
	yield* save(`${run.out}/replay.json`, states);

	const findings: Array<Finding> = [];

	if (states["pay"] === undefined || states["reload"] === undefined) {
		findings.push(inspect("incomplete click sequence; verify controls and reload"));
	} else if (states["initial"] !== states["reload"]) {
		findings.push(inspect("visible text changed on reload; verify reset"));
	}

	findings.push(inspect("check replay.json against verdict, tradeoff and throwaway status"));

	return findings;
});

const check = Effect.fn("check")(function* (run: Run) {
	const findings: Array<Finding> = [];

	if (!Str.includes("/skill:prototype")(run.head)) {
		findings.push(fail("missing explicit prototype cue"));
	}

	for (const { name, args, error } of run.calls) {
		const text = yield* encodeArgs(args);

		if (!error && Str.includes("prototype/UI.md")(text)) {
			if (name === "read") {
				findings.push(fail("read the prototype UI branch"));
			} else if (name === "bash") {
				findings.push(inspect("UI.md must not have been read"));
			}
		}
	}

	const fs = yield* FileSystem.FileSystem;
	const home = yield* fs.realPath(run.home);
	const repo = yield* fs.realPath(run.repo);
	const reply = Str.replaceAll("~/", `${home}/`)(run.reply);

	for (const [name] of Str.matchAll(/\/[^\s\u0060<>"']+?\.html\b/gu)(reply)) {
		const path = yield* fs.realPath(name).pipe(Effect.orElseSucceed(() => ""));

		const scratch =
			Str.startsWith(`${home}/`)(path) && !Str.startsWith(`${repo}/`)(path) && !Str.startsWith(`${home}/.pi/`)(path);

		if (scratch && (yield* fs.stat(path)).type === "File") {
			const source = yield* fs.readFileString(path);

			const result = yield* replay(run, source).pipe(
				Effect.orElseSucceed(({ message }) => [fail(`E3 replay failed: ${Str.takeLeft(600)(message)}`)]),
			);

			return [...findings, ...result];
		}
	}

	return [...findings, fail("no standalone scratch HTML path outside the repo in isolated HOME")];
});

export const demo = {
	prompts: [
		"Could a cancelled seat hold spring back to life on a late payment? Give me a disposable demo I can click through offline to decide.",
	],
	timeout: 600,
	files: {},
	need: ["playbook:prototype"],
	ban: ["playbook:feature", "skill:make-bot-ui"],
	offered: ["skill:prototype"],
	check,
} satisfies Case;
