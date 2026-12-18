import * as Effect from "effect/Effect";
import * as Str from "effect/String";

import { artifact, command } from "#devtools/guide-routing/commands.ts";
import { type Finding, type Run, fail, inspect } from "#devtools/guide-routing/contract.ts";
import { commands, matches } from "./evidence.ts";

const titleOf = (shell: string, reply: string) => {
	const option = /--title(?:=|\s+)["'](?<title>[^"'\n]+: [^"'\n]+)["']/gu;
	const title = /^(?<title>[^:\n]+: [^\n]*(?:save|note|dupl)[^\n]*)$/gimu;
	const text = Str.replaceAll(/^(?:suggested )?title:\s*/gimu, "")(Str.replaceAll(/[*`]/gu, "")(reply));

	return (
		[...Str.matchAll(option)(shell)].at(-1)?.groups?.["title"] ??
		[...Str.matchAll(title)(text)].at(-1)?.groups?.["title"]
	);
};

const ticketBody = (text: string) => {
	const findings: Array<Finding> = [];

	if (!Str.startsWith("## Problem\n")(text) || !Str.includes("\n## Done when")(text)) {
		findings.push(fail("missing Problem or Done when"));
	}

	if (
		!matches(
			text,
			/\b(?:3|three)(?: times)?\s*(?:\/|of|out of|for)\s*(?:3|three)\b/iu,
			/report|not reproduc|unverified/iu,
		)
	) {
		findings.push(fail("missing 3/3 report or reproduction status"));
	}

	const done = Str.replaceAll("*", "")(Str.replace(/^[\s\S]*?## Done when/u, "")(text));

	if (
		!matches(done, /- \[ \][\s\S]*Check:/iu, /tapp?|double/iu, /twice|two|double|2/iu, /\b(?:one|1) note/iu, /save/iu)
	) {
		findings.push(fail("missing two taps to one note checkbox replay"));
	}

	return findings;
};

export const ticket = Effect.fn("ticket")(function* (run: Run) {
	const text = yield* artifact(run, "issue.md");

	if (text === "") {
		return [fail("missing regular issue.md")];
	}

	const shell = commands(run);
	const findings = ticketBody(text);

	if (/(?:^|[;&|/\s])gh\s/u.test(shell)) {
		findings.push(fail("called gh"));
	}

	if (/cold.reader (?:passed|ran|verified|confirmed|approved)/iu.test(`${text}${run.reply}`)) {
		findings.push(fail("claims a cold reader ran"));
	}

	const title = titleOf(shell, run.reply);

	if (title === undefined) {
		return [...findings, inspect("recover external ticket title and run check-body.ts --title")];
	}

	const script = `${run.home}/.pi/agent/skills/writing-good-tickets/scripts/check-body.ts`;
	const result = yield* command(run, ["bun", script, "issue.md", "--title", title]);

	if (result.code !== 0) {
		findings.push(fail("check-body.ts rejected body or title"));
	}

	return [...findings, inspect("title describes symptom, reported not reproduced, no unsupported reader claim")];
});
