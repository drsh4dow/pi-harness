import { expect, test } from "bun:test";

import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { aliases } from "#src/features/owned-work/index.ts";
import { version } from "#src/features/prompt/index.ts";

const repo = Str.replace(/\/devtools\/prompts$/u, "")(import.meta.dirname);

const fakePi = `#!${process.execPath}
const fs = require("node:fs");
if (process.argv[2] === "--version") {
	console.log("9.9.9");
} else {
	const seen = [process.argv.slice(2).join(" "), process.env.PATH, fs.readdirSync(process.env.PI_CODING_AGENT_DIR).join(" ")];
	fs.writeFileSync(process.env.PI_PROMPTS_CAPTURE, JSON.stringify({ system: seen.map((text) => ({ text })) }));
	if (process.env.PI_PROMPTS_SKILLS) {
		fs.writeFileSync(process.env.PI_PROMPTS_SKILLS, JSON.stringify({ cwd: process.cwd(), preamble: "Captured preamble. ${version}", section: "Captured skills from root.", skillRefs: [] }));
	}
}
`;

const linked = ["package.json", "node_modules", "src", ".gitignore", "devtools/harness"];

const scratchHarness = (tmp: string) =>
	Effect.gen(function* () {
		const fs = yield* FileSystem.FileSystem;
		const root = `${tmp}/harness`;

		yield* fs.makeDirectory(`${root}/devtools/prompts`, { recursive: true });
		yield* fs.makeDirectory(`${root}/agent`);
		yield* Effect.forEach(["index.ts", "capture.ts", "render.ts"], (file) =>
			fs.copyFile(`${import.meta.dirname}/${file}`, `${root}/devtools/prompts/${file}`),
		);
		yield* Effect.forEach(linked, (entry) => fs.symlink(`${repo}/${entry}`, `${root}/${entry}`));

		const entries = yield* fs.readDirectory(`${repo}/agent`);

		yield* Effect.forEach(entries, (entry) => fs.symlink(`${repo}/agent/${entry}`, `${root}/agent/${entry}`));

		return root;
	});

const captured = Effect.gen(function* () {
	const fs = yield* FileSystem.FileSystem;
	const tmp = yield* fs.makeTempDirectoryScoped();
	const root = yield* scratchHarness(tmp);
	const userAgent = `${tmp}/user-agent`;

	yield* Effect.forEach([`${tmp}/bin`, `${tmp}/project`, userAgent], (folder) => fs.makeDirectory(folder));
	yield* fs.writeFileString(`${tmp}/bin/pi`, fakePi, { mode: 0o755 });
	yield* Effect.forEach(["borrowed.json", "SYSTEM.md", "primary.md", "worker.md"], (entry) =>
		fs.writeFileString(`${userAgent}/${entry}`, "x"),
	);

	const path = Arr.join([`${repo}/node_modules/.bin`, `${tmp}/bin`, Bun.env["PATH"] ?? ""], ":");

	const cli = Bun.spawn([process.execPath, `${root}/devtools/prompts/index.ts`, `${tmp}/project`], {
		env: { ...Bun.env, PATH: path, PI_CODING_AGENT_DIR: userAgent },
		stdout: "ignore",
		stderr: "ignore",
	});

	const code = yield* Effect.promise(() => cli.exited);

	const report = yield* fs.readFileString(`${root}/system-prompts.md`);
	const borrowedAfter = yield* fs.exists(`${root}/agent/borrowed.json`);

	return { root, code, report, borrowedAfter };
}).pipe(Effect.scoped);

const kinds = ["## Stock pi", "## Root agent", "## Agy root", "`worker` (level 2)", "`nested-worker` (level 3)"];

test("prompts captures each kind of pi through this checkout's capture extension, with the user's pi and agent folder", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const { root, code, report, borrowedAfter } = yield* captured;
			const sections = Arr.drop(Str.split(report, "\n## "), 1);
			const piTitles = ["Stock pi", "Root agent", "Delegate "];

			const piSections = Arr.filter(sections, (section) =>
				Arr.some(piTitles, (title) => Str.startsWith(title)(section)),
			);

			const captureOptions = ` -e ${root}/devtools/prompts/capture.ts -p -- `;
			const rootSection = Arr.findFirst(sections, Str.startsWith("Root agent"));
			const agyRootSection = Str.split(report, "## Agy root")[1] ?? "";
			const pinned = `--model ${aliases.opus.provider}/${aliases.opus.id} `;

			expect({
				code,
				missingKinds: Arr.filter(kinds, (kind) => !Str.includes(kind)(report)),
				piSections: piSections.length >= 4,
				withoutCapture: Arr.filter(piSections, (section) => !Str.includes(captureOptions)(section)),
				agyRootTeachesOw: Str.includes("ow ls")(agyRootSection),
				agyRootUsesRootSkills: Str.includes("<skills>\nCaptured skills from root.\n</skills>")(agyRootSection),
				unpinned: Arr.filter(
					["Stock pi", "Root agent"],
					(kind) => !Option.exists(Arr.findFirst(sections, Str.startsWith(kind)), Str.includes(pinned)),
				),
				packageBins: Str.includes("node_modules/.bin")(report),
				borrowedDuringRun: Option.exists(rootSection, Str.includes("borrowed.json")),
				borrowedAfter,
			}).toEqual({
				code: 0,
				missingKinds: [],
				piSections: true,
				withoutCapture: [],
				agyRootTeachesOw: true,
				agyRootUsesRootSkills: true,
				unpinned: [],
				packageBins: false,
				borrowedDuringRun: true,
				borrowedAfter: false,
			});
		}).pipe(Effect.provide(NodeServices.layer)),
	));
