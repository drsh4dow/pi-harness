interface Config {
	readonly linksFile: string;
	readonly port: number;
}

const readConfig = (): Config => ({
	linksFile: process.env["LINKS_FILE"] ?? "links.json",
	port: Number(process.env["PORT"] ?? "3000"),
});

export { readConfig, type Config };
