import { expect, test } from "bun:test";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");

test("reject runtime crossings, session work at init and writes on a read-only client", () => {
	const cwd = mkdtempSync(join(tmpdir(), "shop-"));
	try {
		for (const path of ["package.json", "packages", "tsconfig.json", ".dependency-cruiser.json", "alchemy.run.ts"])
			cpSync(join(root, path), join(cwd, path), { recursive: true });
		cpSync(join(root, "node_modules"), join(cwd, "node_modules"), { recursive: true, verbatimSymlinks: true });
		const run = (command: string, ...args: string[]) => {
			const result = Bun.spawnSync([join(root, "node_modules/.bin", command), ...args], { cwd });
			const diagnostics = result.stdout.toString() + result.stderr.toString();
			expect(result.exitCode, diagnostics).toBeGreaterThan(0);
			return diagnostics;
		};
		writeFileSync(join(cwd, "packages/web/leak.ts"), 'export type { Buyer } from "#server/Buyer.process.ts";');
		writeFileSync(join(cwd, "packages/domain/leak.ts"), 'export { Worker } from "@alchemy.run/cloudflare";');
		writeFileSync(join(cwd, "packages/server/leak.ts"), 'export { default } from "../../alchemy.run.ts";');
		const graph = run("depcruise", "packages", "alchemy.run.ts", "-T", "err");
		for (const rule of ["web-through-api", "pure-domain", "server-imports"]) expect(graph).toContain(rule);
		writeFileSync(
			join(cwd, "packages/Invalid.ts"),
			`
			import * as Cloudflare from "@alchemy.run/cloudflare";
			import type { Session } from "@alchemy.run/ai/Process";
			import * as Domain from "@alchemy.run/domain";
			import * as UI from "@alchemy.run/domain/EffectUI";
			import * as Effect from "effect/Effect";
			import { Shop } from "./domain/Shop.model.ts";
			declare const session: Session;
			const init = Effect.as(Effect.orDie(session.status), {});
			export class Bad extends Cloudflare.Worker<Bad>()("Bad", { main: import.meta.url }, init) {}
			class ReadOnly extends Domain.Api("ReadOnly", { model: Shop, commands: [], views: [], queries: [], streams: [] }) {}
			export const leaked = UI.make(ReadOnly).Reserve;
		`,
		);
		const types = run("tsc", "--pretty", "false");
		expect(types).toContain("Type 'RuntimeContext' is not assignable");
		expect(types).toContain("Property 'Reserve' does not exist");
	} finally {
		rmSync(cwd, { force: true, recursive: true });
	}
}, 30_000);
