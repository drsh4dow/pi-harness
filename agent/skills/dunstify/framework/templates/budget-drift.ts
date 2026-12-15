import { expect } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const driftFixture = (
	repo: string,
	runner: string,
	files: string[],
	budget: (verb: string) => { code: number; output: string },
) => {
	const path = join(repo, runner);
	const snapshot = () => files.map((file) => existsSync(join(repo, file)) ? readFileSync(join(repo, file), "utf8") : null);
	return (verb: "record" | "finish", edited: string) => {
		const original = readFileSync(path, "utf8");
		const before = snapshot();
		expect(edited).not.toBe(original);
		writeFileSync(path, edited);
		expect(budget(verb)).toMatchObject({ code: 1, output: expect.stringContaining(`Restore the gate block in ${runner}`) });
		expect(snapshot()).toEqual(before);
		expect(readFileSync(path, "utf8")).toBe(edited);
		writeFileSync(path, original);
	};
};
