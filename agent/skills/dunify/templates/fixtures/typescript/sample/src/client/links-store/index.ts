import { readConfig } from "#src/client/config/index.ts";
import { z } from "zod";

const linkSchema = z.object({ id: z.string(), reachable: z.boolean(), url: z.string() });

type Link = z.infer<typeof linkSchema>;

let lastWrite: Promise<void> = Promise.resolve();

const readLinks = async (): Promise<Array<Link>> => {
	const { linksFile } = readConfig();

	if (!(await Bun.file(linksFile).exists())) {
		return [];
	}

	return z.array(linkSchema).parse(await Bun.file(linksFile).json());
};

const addLink = async (draft: Readonly<Omit<Link, "id">>): Promise<Link> => {
	const link = { id: crypto.randomUUID(), reachable: draft.reachable, url: draft.url };
	const previous = lastWrite;

	const write = async (): Promise<void> => {
		await Promise.allSettled([previous]);

		const links = [...(await readLinks()), link];

		await Bun.write(readConfig().linksFile, JSON.stringify(links));
	};

	lastWrite = write();
	await lastWrite;

	return link;
};

export { addLink, readLinks, type Link };
