import { existsSync, readFileSync } from "node:fs";
import { availableParallelism, freemem } from "node:os";

const gib = 2 ** 30;

export function limits({ cpu, memory, threads }: { cpu: number; memory: number; threads: number }) {
	const availableCpu = Math.max(0, cpu - Math.ceil(cpu / 4));
	const availableBytes = Math.max(0, memory - Math.max(gib, Math.ceil(memory / 4)));
	const readers = Math.min(6, availableCpu, Math.floor(availableBytes / (gib / 2)));
	const heavy = Math.min(2, Math.floor(availableCpu / threads), Math.floor(availableBytes / (2 * gib)));
	return { cpu, memory, threads, availableCpu, availableBytes, readers, heavy };
}

const cgroup = (file: string) => {
	const path = `/sys/fs/cgroup/${file}`;
	return existsSync(path) ? readFileSync(path, "utf8").trim() : "max";
};

export function capacity(threads: number) {
	if (!Number.isSafeInteger(threads) || threads < 1)
		throw new Error("Expected positive integer threads per heavy job");
	let cpu = availableParallelism();
	let memory = Math.min(freemem(), process.availableMemory?.() ?? Infinity);
	if (process.platform === "linux") {
		const [quota, period] = cgroup("cpu.max").split(" ");
		if (quota !== "max") cpu = Math.min(cpu, Math.ceil(Number(quota) / Number(period)));
		const max = cgroup("memory.max");
		if (max !== "max") memory = Math.min(memory, Math.max(0, Number(max) - Number(cgroup("memory.current"))));
	}
	if (!Number.isFinite(cpu + memory)) throw new Error("Cannot determine CPU or memory limits");
	return limits({ cpu, memory, threads });
}
