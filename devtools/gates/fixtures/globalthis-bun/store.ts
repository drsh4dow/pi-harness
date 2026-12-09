const fallback = undefined;

{
	globalThis.Bun.file;
}
{
	globalThis.Bun?.file;
}
{
	globalThis?.Bun.file;
}
{
	const { file } = globalThis.Bun;
}
{
	const { file: renamed } = globalThis.Bun;
}
{
	const { file = fallback } = globalThis.Bun;
}
{
	let renamed;
	({ file: renamed } = globalThis.Bun);
}
{
	globalThis.Bun.write;
}
{
	globalThis.Bun?.write;
}
{
	globalThis?.Bun.write;
}
{
	const { write } = globalThis.Bun;
}
{
	const { write: renamed } = globalThis.Bun;
}
{
	const { write = fallback } = globalThis.Bun;
}
{
	let renamed;
	({ write: renamed } = globalThis.Bun);
}
