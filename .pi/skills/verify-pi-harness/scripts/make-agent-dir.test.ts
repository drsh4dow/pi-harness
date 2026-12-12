import { afterEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
	lstatSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readlinkSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const script = join(import.meta.dir, "make-agent-dir.sh");
const checkoutSettings = '{"defaultModel":"checkout"}\n';
const folders: string[] = [];

const world = () => {
	const root = mkdtempSync(join(tmpdir(), "agent-dir-"));
	folders.push(root);
	const checkout = join(root, "checkout");
	const home = join(root, "home");
	const liveAgent = join(home, ".pi", "agent");
	mkdirSync(join(checkout, "agent", "skills"), { recursive: true });
	mkdirSync(liveAgent, { recursive: true });
	writeFileSync(join(checkout, ".gitignore"), "!/agent/skills/\n!/agent/settings.json\n");
	writeFileSync(join(checkout, "agent", "settings.json"), checkoutSettings);
	writeFileSync(join(liveAgent, "settings.json"), '{"defaultModel":"live"}\n');
	writeFileSync(join(liveAgent, "auth.json"), "{}\n");
	writeFileSync(join(liveAgent, "models.json"), '{"providers":"live"}\n');
	return { checkout, home, liveAgent, dest: join(root, "agent") };
};

const makeAgentDir = ({ checkout, dest, home }: { checkout: string; dest: string; home: string }) =>
	spawnSync("sh", [script, checkout, dest], { encoding: "utf8", env: { ...process.env, HOME: home } }).status;

afterEach(() => {
	for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

test("a fresh agent folder gets its own copy of the checkout's settings and leaves the checkout unchanged", () => {
	const w = world();
	expect(makeAgentDir(w)).toBe(0);
	expect(readFileSync(join(w.checkout, "agent", "settings.json"), "utf8")).toBe(checkoutSettings);
	expect(lstatSync(join(w.dest, "settings.json")).isSymbolicLink()).toBe(false);
	expect(readFileSync(join(w.dest, "settings.json"), "utf8")).toBe(checkoutSettings);
	expect(readlinkSync(join(w.dest, "auth.json"))).toBe(join(w.liveAgent, "auth.json"));
	expect(readFileSync(join(w.dest, "models.json"), "utf8")).toBe('{"providers":"live"}\n');
});

test("rerunning on an agent folder whose settings link into the checkout replaces the link without writing through it", () => {
	const w = world();
	mkdirSync(w.dest);
	symlinkSync(join(w.checkout, "agent", "settings.json"), join(w.dest, "settings.json"));
	expect(makeAgentDir(w)).toBe(0);
	expect(readFileSync(join(w.checkout, "agent", "settings.json"), "utf8")).toBe(checkoutSettings);
	expect(lstatSync(join(w.dest, "settings.json")).isSymbolicLink()).toBe(false);
	expect(readFileSync(join(w.dest, "settings.json"), "utf8")).toBe(checkoutSettings);
});
