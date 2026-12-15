import * as Domain from "@alchemy.run/domain";
import * as RpcMiddleware from "effect/rpc/RpcMiddleware";
import * as Schema from "effect/Schema";

export const Actor = Schema.Literals(["human", "assistant"]);
export class CurrentActor extends Domain.RequestContext<CurrentActor>()("Shop/CurrentActor", Actor) {}
export class Unauthorized extends Schema.TaggedError<Unauthorized>()("Unauthorized", {}) {}
export class Session extends RpcMiddleware.Service<Session, { provides: CurrentActor }>()("Shop/Session", {
	error: Unauthorized,
}) {}
