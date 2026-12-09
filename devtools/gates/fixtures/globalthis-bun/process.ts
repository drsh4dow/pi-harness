const fallback = undefined;

{
	globalThis.Bun.spawn;
}
{
	globalThis.Bun?.spawn;
}
{
	globalThis?.Bun.spawn;
}
{
	const { spawn } = globalThis.Bun;
}
{
	const { spawn: renamed } = globalThis.Bun;
}
{
	const { spawn = fallback } = globalThis.Bun;
}
{
	let renamed;
	({ spawn: renamed } = globalThis.Bun);
}
{
	globalThis.Bun.spawnSync;
}
{
	globalThis.Bun?.spawnSync;
}
{
	globalThis?.Bun.spawnSync;
}
{
	const { spawnSync } = globalThis.Bun;
}
{
	const { spawnSync: renamed } = globalThis.Bun;
}
{
	const { spawnSync = fallback } = globalThis.Bun;
}
{
	let renamed;
	({ spawnSync: renamed } = globalThis.Bun);
}
{
	globalThis.Bun.$;
}
{
	globalThis.Bun?.$;
}
{
	globalThis?.Bun.$;
}
{
	const { $ } = globalThis.Bun;
}
{
	const { $: renamed } = globalThis.Bun;
}
{
	const { $ = fallback } = globalThis.Bun;
}
{
	let renamed;
	({ $: renamed } = globalThis.Bun);
}
