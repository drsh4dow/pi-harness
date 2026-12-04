import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import process from "node:process";

interface Serve {
	readonly command: string;
	readonly url: string;
}

interface HttpStep {
	readonly body?: string;
	readonly kind: "http";
	readonly line: string;
	readonly method: string;
	readonly path: string;
}

type Step =
	| HttpStep
	| { readonly kind: "read"; readonly line: string; readonly path: string }
	| { readonly command: string; readonly kind: "run"; readonly line: string };

type Directive =
	| Step
	| { readonly kind: "env"; readonly pair: string }
	| { readonly kind: "header"; readonly name: string }
	| { readonly kind: "mask"; readonly pattern: string }
	| { readonly kind: "serve"; readonly serve: Serve };

type Kind = Directive["kind"];

interface Scenario {
	readonly env: ReadonlyArray<string>;
	readonly headers: ReadonlyArray<string>;
	readonly masks: ReadonlyArray<string>;
	readonly serve: Serve | undefined;
	readonly steps: ReadonlyArray<Step>;
}

interface Slots {
	readonly dir: string;
	readonly port: number;
}

interface Play {
	readonly base: string;
	readonly scenario: Scenario;
	readonly slots: Slots;
}

type Groups = Readonly<Partial<Record<string, string>>>;

const pinStep = "bun tools/pin.ts";
const scenarioSuffix = /\.scenario$/u;
const firstArgument = 2;
const usageExit = 2;
const differsExit = 1;
const anyFreePort = 0;
const pollMs = 50;
const startupMs = 10_000;
const excerptChars = 60;
const lineNumberBase = 1;
const lineStart = 0;
const none = 0;
const oneServe = 1;
const stepPrefix = "step ";
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

const grammar: Readonly<Record<Kind, RegExp>> = {
	env: /^env (?<pair>[A-Za-z_]\w*=.*)$/u,
	header: /^header (?<name>\S+)$/u,
	http: /^http (?<method>[A-Z]+) (?<path>\/\S*)(?: (?<body>.+))?$/u,
	mask: /^mask (?<pattern>.+)$/u,
	read: /^read (?<path>.+)$/u,
	run: /^run (?<command>.+)$/u,
	serve: /^serve (?<url>\S+) (?<command>.+)$/u,
};

const isKind = (word: string): word is Kind => Object.hasOwn(grammar, word);

const httpStep = (groups: Groups, line: string): HttpStep => {
	const { body, method = "", path: stepPath = "" } = groups;

	if (body === globalThis.undefined) {
		return { kind: "http", line, method, path: stepPath };
	}

	return { body, kind: "http", line, method, path: stepPath };
};

const directiveOf = (kind: Kind, groups: Groups, line: string): Directive => {
	const {
		command = "",
		name = "",
		pair = "",
		path: stepPath = "",
		pattern = "",
		url = "",
	} = groups;

	switch (kind) {
		case "env": {
			return { kind, pair };
		}

		case "header": {
			return { kind, name };
		}

		case "http": {
			return httpStep(groups, line);
		}

		case "mask": {
			return { kind, pattern };
		}

		case "read": {
			return { kind, line, path: stepPath };
		}

		case "run": {
			return { command, kind, line };
		}

		case "serve": {
			return { kind, serve: { command, url } };
		}

		default: {
			return kind satisfies never;
		}
	}
};

const scenarioLines = [
	"env NAME=value",
	"serve <url> <command>",
	"header <name>",
	"mask <regex>",
	"http <METHOD> </path> [<body>]",
	"run <command>",
	"read <path>",
];

const noScenarioLine = (file: string, line: string, number: number): Error =>
	new Error(
		`${file}:${String(number)}: "${line}" is no scenario line. Write each line as one of: ${scenarioLines.join(", ")}.`,
	);

const parseLine = (file: string, line: string, number: number): Directive => {
	const [word = ""] = line.split(" ");

	if (!isKind(word)) {
		throw noScenarioLine(file, line, number);
	}

	const match = grammar[word].exec(line);

	if (match === null) {
		throw noScenarioLine(file, line, number);
	}

	return directiveOf(word, match.groups ?? {}, line);
};

const ofKind = <Wanted extends Kind>(
	directives: ReadonlyArray<Directive>,
	wanted: Wanted,
): Array<Extract<Directive, { readonly kind: Wanted }>> =>
	directives.filter(
		(directive): directive is Extract<Directive, { readonly kind: Wanted }> =>
			directive.kind === wanted,
	);

const isStep = (directive: Directive): directive is Step =>
	directive.kind === "http" || directive.kind === "read" || directive.kind === "run";

const parseScenario = (file: string, text: string): Scenario => {
	const directives = text
		.split("\n")
		.entries()
		.filter(([, line]: readonly [number, string]) => line !== "")
		.map(([index, line]: readonly [number, string]) =>
			parseLine(file, line, index + lineNumberBase),
		)
		.toArray();

	const steps = directives.filter((directive) => isStep(directive));
	const serves = ofKind(directives, "serve").map((directive) => directive.serve);
	const [serve] = serves;

	if (steps.length === none || serves.length > oneServe) {
		throw new Error(`${file} needs at least one step and at most one serve line.`);
	}

	if (serve === globalThis.undefined && steps.some((step) => step.kind === "http")) {
		throw new Error(`${file} has an http step, so it needs a serve line that starts the program.`);
	}

	return {
		env: ofKind(directives, "env").map((directive) => directive.pair),
		headers: ofKind(directives, "header").map((directive) => directive.name),
		masks: ofKind(directives, "mask").map((directive) => directive.pattern),
		serve,
		steps,
	};
};

const fill = (text: string, slots: Slots): string =>
	text.replaceAll("{dir}", slots.dir).replaceAll("{port}", String(slots.port));

const scrub = (text: string, play: Play): string => {
	const unfilled = text
		.replaceAll(play.slots.dir, "{dir}")
		.replaceAll(String(play.slots.port), "{port}");

	if (play.scenario.masks.length === none) {
		return unfilled;
	}

	const masks = new RegExp(play.scenario.masks.map((mask) => `(?:${mask})`).join("|"), "gu");

	return unfilled.replaceAll(masks, "{masked}");
};

const pinned = (label: string, text: string, play: Play): string =>
	`${label} ${JSON.stringify(scrub(text, play))}`;

const shell = (command: string, play: Play): Array<string> => [
	"env",
	...play.scenario.env.map((pair) => fill(pair, play.slots)),
	"sh",
	"-c",
	fill(command, play.slots),
];

const request = (step: HttpStep, slots: Slots): RequestInit => {
	if (step.body === globalThis.undefined) {
		return { method: step.method };
	}

	return { body: fill(step.body, slots), method: step.method };
};

const observeHttp = async (step: HttpStep, play: Play): Promise<Array<string>> => {
	const response = await fetch(
		new URL(fill(step.path, play.slots), play.base),
		request(step, play.slots),
	);

	const headers = play.scenario.headers.map((name) => {
		const value = response.headers.get(name);

		if (value === null) {
			return `header ${name} absent`;
		}

		return `header ${name} ${JSON.stringify(scrub(value, play))}`;
	});

	return [
		`status ${String(response.status)}`,
		...headers,
		pinned("body", decoder.decode(await response.arrayBuffer()), play),
	];
};

const observeRead = async (filePath: string, play: Play): Promise<Array<string>> => {
	const file = Bun.file(fill(filePath, play.slots));

	if (!(await file.exists())) {
		return ["missing"];
	}

	return [pinned("bytes", decoder.decode(await file.arrayBuffer()), play)];
};

const observeRun = async (command: string, play: Play): Promise<Array<string>> => {
	const child = Bun.spawn(shell(command, play), { stderr: "inherit", stdout: "pipe" });
	const stdout = decoder.decode(await new Response(child.stdout).arrayBuffer());

	return [`exit ${String(await child.exited)}`, pinned("stdout", stdout, play)];
};

const observe = async (step: Step, play: Play): Promise<Array<string>> => {
	switch (step.kind) {
		case "http": {
			const observed = await observeHttp(step, play);

			return observed;
		}

		case "read": {
			const observed = await observeRead(step.path, play);

			return observed;
		}

		case "run": {
			const observed = await observeRun(step.command, play);

			return observed;
		}

		default: {
			return step satisfies never;
		}
	}
};

const freePort = async (): Promise<number> => {
	const probe = Bun.serve({ fetch: () => new Response(), port: anyFreePort });
	const { port } = probe;

	await probe.stop();

	if (port === globalThis.undefined) {
		throw new Error("Bun.serve on port 0 reported no port.");
	}

	return port;
};

const answers = async (url: string): Promise<boolean> => {
	try {
		await fetch(url);

		return true;
	} catch {
		return false;
	}
};

const waitUntilUp = async (url: string, exited: () => boolean, deadline: number): Promise<void> => {
	if (await answers(url)) {
		return;
	}

	if (exited() || Date.now() > deadline) {
		throw new Error(
			`${url} never answered, so the serve line's command did not start the program.`,
		);
	}

	await Bun.sleep(pollMs);
	await waitUntilUp(url, exited, deadline);
};

const observeAll = async (play: Play): Promise<string> => {
	const observed = await Array.fromAsync(
		play.scenario.steps.entries(),
		async ([index, step]: readonly [number, Step]) => [
			`${stepPrefix}${String(index + lineNumberBase)}: ${step.line}`,
			...(await observe(step, play)),
		],
	);

	return observed
		.flat()
		.map((line) => `${line}\n`)
		.join("");
};

const playServed = async (serve: Serve, scenario: Scenario, slots: Slots): Promise<string> => {
	const play = { base: fill(serve.url, slots), scenario, slots };

	const server = Bun.spawn(shell(`exec ${serve.command}`, play), {
		stderr: "inherit",
		stdout: "inherit",
	});

	try {
		await waitUntilUp(play.base, () => server.exitCode !== null, Date.now() + startupMs);

		return await observeAll(play);
	} finally {
		server.kill();
		await server.exited;
	}
};

const playScenario = async (scenario: Scenario): Promise<string> => {
	const slots = { dir: await mkdtemp(path.join(os.tmpdir(), "pin-")), port: await freePort() };

	try {
		if (scenario.serve === globalThis.undefined) {
			return await observeAll({ base: "", scenario, slots });
		}

		return await playServed(scenario.serve, scenario, slots);
	} finally {
		await rm(slots.dir, { force: true, recursive: true });
	}
};

const excerpt = (line: string, column: number): string =>
	line.slice(Math.max(lineStart, column - excerptChars), column + excerptChars);

const firstMismatch = (was: ArrayLike<string>, is: ArrayLike<string>): number =>
	Array.from({ length: Math.max(was.length, is.length) }, (_item, at) => at).find(
		(at) => was[at] !== is[at],
	) ?? lineStart;

const firstDifference = (pinFile: string, recorded: string, now: string): string => {
	const was = recorded.split("\n");
	const is = now.split("\n");
	const index = firstMismatch(was, is);
	const before = was[index] ?? "";
	const after = is[index] ?? "";
	const column = firstMismatch(before, after);

	const step =
		was.slice(lineStart, index + lineNumberBase).findLast((line) => line.startsWith(stepPrefix)) ??
		"the start";

	return [
		`${pinFile} differs at line ${String(index + lineNumberBase)}, column ${String(column + lineNumberBase)}, in ${step}`,
		`  recorded: ${excerpt(before, column)}`,
		`  now:      ${excerpt(after, column)}`,
		`Find what changed the program's output and keep the recorded value. Rerun ${pinStep} record only for a change the user approved.`,
	].join("\n");
};

const usage = (): void => {
	process.stderr.write(`usage: ${pinStep} record | compare <name>.scenario\n`);
	process.exitCode = usageExit;
};

const [verb = "", scenarioFile = ""] = process.argv.slice(firstArgument);
const pinFile = scenarioFile.replace(scenarioSuffix, ".pin");

if (!["compare", "record"].includes(verb) || pinFile === scenarioFile) {
	usage();
} else {
	const observed = await playScenario(
		parseScenario(scenarioFile, await Bun.file(scenarioFile).text()),
	);

	if (verb === "record") {
		await Bun.write(pinFile, observed);
		process.stdout.write(`wrote ${pinFile}\n`);
	} else {
		const recorded = await Bun.file(pinFile).text();

		if (recorded === observed) {
			process.stdout.write(`${pinFile} matches, byte for byte\n`);
		} else {
			process.stderr.write(`${firstDifference(pinFile, recorded, observed)}\n`);
			process.exitCode = differsExit;
		}
	}
}
