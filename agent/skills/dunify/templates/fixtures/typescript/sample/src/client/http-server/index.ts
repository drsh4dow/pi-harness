type Method = "GET" | "POST";

type RouteRequest = Readonly<Pick<Request, "json" | "method" | "text" | "url">>;

interface Route {
	readonly handle: (request: RouteRequest) => Promise<Response> | Response;
	readonly method: Method;
	readonly path: string;
}

interface ServerOptions {
	readonly port: number;
	readonly routes: ReadonlyArray<Route>;
}

const notFound = 404;

const startServer = ({ port, routes }: ServerOptions): Bun.Server<undefined> => {
	const handlers = new Map(routes.map((route) => [`${route.method} ${route.path}`, route.handle]));

	if (handlers.size !== routes.length) {
		throw new Error("Two routes share one method and path.");
	}

	return Bun.serve({
		fetch: async (request: RouteRequest) => {
			const handle = handlers.get(`${request.method} ${new URL(request.url).pathname}`);

			if (!handle) {
				return new Response("not found", { status: notFound });
			}

			const response = await handle(request);

			return response;
		},
		port,
	});
};

export { startServer, type Route, type RouteRequest };
