import { expect, test } from "bun:test";

import { offerOf } from "./offer.ts";

const roleOf = (preamble: string) =>
	offerOf({ role: "system", content: "", timestamp: 0, sections: { preamble } }).role;

test("historical primaries and workers sharing the same preferences are counted separately", () => {
	const shared = "You're my engineering partner.";

	expect(roleOf(shared)).toBe("root");
	expect(roleOf(`${shared}\n\nYou are a worker. Your final reply goes to your parent.`)).toBe("worker");
});

test("a historical root role block still reads as the root", () => {
	expect(roleOf("<role>\nYou work for the human at this terminal.\n</role>")).toBe("root");
});

test("historical owner and leaf sessions keep their recorded roles", () => {
	expect(roleOf("<role>\nYou own one slice.\n</role>")).toBe("owner");
	expect(roleOf("<role>\nYou are a leaf.\n</role>")).toBe("leaf");
});

test("the current harness preamble identifies a primary even without a verified offer", () => {
	const preamble = "You are a coding agent operating inside a custom harness.";
	const skills = "<available_skills>\n- stale: not sent\n</available_skills>";
	const offer = offerOf({ role: "system", content: "", timestamp: 0, sections: { preamble, skills } });

	expect(offer).toEqual({ role: "root", listed: "unknown" });
});

test("an unrecognized preamble reads as none", () => {
	expect(roleOf("You are a helpful assistant.")).toBe("none");
});
