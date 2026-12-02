import type { Route } from "#src/client/http-server/index.ts";
import { routes as healthRoutes } from "#src/features/health/index.ts";
import { routes as linksRoutes } from "#src/features/links/index.ts";

const routes: ReadonlyArray<Route> = [...healthRoutes, ...linksRoutes];

export { routes };
