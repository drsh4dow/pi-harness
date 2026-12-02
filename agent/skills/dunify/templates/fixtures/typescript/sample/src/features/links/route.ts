import type { Route, RouteRequest } from "#src/client/http-server/index.ts";
import { addLink, readLinks } from "#src/client/links-store/index.ts";
import { isReachable } from "#src/client/link-check/index.ts";
import { z } from "zod";

const created = 201;
const badRequest = 400;

const draftSchema = z.object({ url: z.url() });

const listLinks = async (): Promise<Response> => Response.json(await readLinks());

const postLink = async (request: RouteRequest): Promise<Response> => {
	const draft = draftSchema.safeParse(await request.json());

	if (!draft.success) {
		return new Response("url required", { status: badRequest });
	}

	const { url } = draft.data;
	const link = await addLink({ reachable: await isReachable(url), url });

	return Response.json(link, { status: created });
};

const routes: ReadonlyArray<Route> = [
	{ handle: listLinks, method: "GET", path: "/links" },
	{ handle: postLink, method: "POST", path: "/links" },
];

export { routes };
