import { readFileSync } from "node:fs";
import { capacity } from "./capacity.ts";

export function wave(path: string, threads: number) {
	const limits = capacity(threads);
	const [header, ...rows] = readFileSync(path, "utf8").trimEnd().split(/\r?\n/u);
	if (header !== "id\tclass\tstate") throw new Error("Expected queue columns: id, class, state");
	const states = new Set(["pending", "active", "blocked", "completed", "verified"]);
	const seen = new Set<string>();
	const pending: Record<"readers" | "heavy", string[]> = { readers: [], heavy: [] };
	const active: typeof pending = { readers: [], heavy: [] };
	for (const line of rows) {
		const [id, kind, state, extra] = line.split("\t");
		if (
			!id ||
			seen.has(id) ||
			(kind !== "readers" && kind !== "heavy") ||
			!state ||
			!states.has(state) ||
			extra !== undefined
		)
			throw new Error(`Invalid or duplicate queue item: ${line}`);
		seen.add(id);
		if (state === "pending") pending[kind].push(id);
		if (state === "active") active[kind].push(id);
	}
	if (active.readers.length && active.heavy.length) throw new Error("Drain readers before starting heavy work");
	const kind = active.heavy.length || (!active.readers.length && !pending.readers.length) ? "heavy" : "readers";
	const free = Math.max(0, limits[kind] - active[kind].length);
	const start = pending[kind].slice(0, free);
	return {
		limits,
		kind,
		active: active[kind],
		start,
		queued: pending.heavy.length + pending.readers.length - start.length,
	};
}
