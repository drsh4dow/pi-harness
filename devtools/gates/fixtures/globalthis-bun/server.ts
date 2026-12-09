const fallback = undefined;

{
	globalThis.Bun.serve;
}
{
	globalThis.Bun?.serve;
}
{
	globalThis?.Bun.serve;
}
{
	const { serve } = globalThis.Bun;
}
{
	const { serve: renamed } = globalThis.Bun;
}
{
	const { serve = fallback } = globalThis.Bun;
}
{
	let renamed;
	({ serve: renamed } = globalThis.Bun);
}
