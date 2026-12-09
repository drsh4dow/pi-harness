const fallback = undefined;

{
	globalThis.Bun.sleep;
}
{
	globalThis.Bun?.sleep;
}
{
	globalThis?.Bun.sleep;
}
{
	const { sleep } = globalThis.Bun;
}
{
	const { sleep: renamed } = globalThis.Bun;
}
{
	const { sleep = fallback } = globalThis.Bun;
}
{
	let renamed;
	({ sleep: renamed } = globalThis.Bun);
}
