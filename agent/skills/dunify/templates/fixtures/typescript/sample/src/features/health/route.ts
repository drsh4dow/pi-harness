import type { Route } from "#src/client/http-server/index.ts";

const health = (): Response => new Response("ok");

const routes: ReadonlyArray<Route> = [{ handle: health, method: "GET", path: "/health" }];

export { routes };
