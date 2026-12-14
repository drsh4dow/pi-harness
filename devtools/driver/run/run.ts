import type * as Duration from "effect/Duration";
import type * as Effect from "effect/Effect";
import type * as Option from "effect/Option";
import type * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";

import type { ScenarioFailed } from "#devtools/driver/failed.ts";
import type { Sessions } from "#devtools/driver/sessions/index.ts";
import type { TuiRequest, TuiRoot } from "#devtools/driver/tty/index.ts";
import type { Exited } from "#devtools/driver/world/index.ts";
import type { Root } from "./root.ts";
import type { SpawnRequest, Spawned } from "./spawn.ts";

export interface Run {
	readonly pi: { readonly version: string; readonly path: string };
	readonly agentDir: string;
	readonly home: string;
	readonly root: Root;
	readonly waitFor: <Found>(
		what: string,
		within: Duration.Input,
		find: (sessions: Sessions) => Option.Option<Found>,
	) => Effect.Effect<Found, ScenarioFailed>;
	readonly exec: (argv: readonly [string, ...Array<string>]) => Effect.Effect<Exited, ScenarioFailed>;
	readonly say: (value: Schema.Json) => Effect.Effect<void>;
	readonly check: (condition: boolean, claim: string) => Effect.Effect<void, ScenarioFailed>;
	readonly spawn: (request: SpawnRequest) => Effect.Effect<Spawned, ScenarioFailed, Scope.Scope>;
	readonly spawnTui: (request: TuiRequest) => Effect.Effect<TuiRoot, ScenarioFailed, Scope.Scope>;
}
