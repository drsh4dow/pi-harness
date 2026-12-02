import { readConfig } from "#src/client/config/index.ts";
import { routes } from "#src/registry.ts";
import { startServer } from "#src/client/http-server/index.ts";

startServer({ port: readConfig().port, routes });
