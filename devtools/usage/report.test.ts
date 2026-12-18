import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Str from "effect/String";

import { guideEvents } from "./events.ts";
import { libraryOf } from "./guides.ts";
import { reportOf } from "./report.ts";
import type { SessionFacts } from "./session.ts";

test("only verified offers count and names shared across kinds stay distinct", () => {
	const library = libraryOf({
		today: [
			{ kind: "skill", name: "prototype", text: "" },
			{ kind: "playbook", name: "prototype", text: "" },
		],
		past: [],
	});

	const session: SessionFacts = {
		role: "worker",
		scope: "product",
		started: "2026-10-01",
		listed: "unknown",
		loaded: new Map(),
		events: new Set(guideEvents),
		delegateCalls: [],
	};

	const legacy = reportOf({ library, sessions: [session] });
	const mixed = reportOf({ library, sessions: [session, { ...session, listed: new Set(["playbook:prototype"]) }] });

	expect(legacy).toContain("| skill:prototype | unknown |");
	expect(legacy).toContain("| git commit | 1 | skill:writing-good-commits | unknown |");
	expect(mixed).toContain("1 verified, 1 unknown");
	expect(mixed).toContain("| skill:prototype | 0 |");
	expect(mixed).toContain("| playbook:prototype | 1 |");
});

test("the report has a section per guide kind, then the events, then the delegate calls", () => {
	const report = reportOf({ library: libraryOf({ today: [], past: [] }), sessions: [] });
	const headings = Arr.filter(Str.split(report, "\n"), Str.startsWith("## "));

	expect(Arr.map(headings, (heading) => Str.split(heading, " (")[0])).toEqual([
		"## principles",
		"## playbooks",
		"## skills",
		"## events",
		"## delegate calls",
	]);
});
