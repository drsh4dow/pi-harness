import * as Mac from "effect/crypto/Mac";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { CurrentActor, Session, Unauthorized } from "#domain/Session.middleware.ts";

const encoder = new TextEncoder();

export const sessions = (human: string, assistant?: string) =>
	Layer.succeed(Session, (effect, { headers }) => {
		const header = headers["authorization"];
		if (!header) return Effect.fail(new Unauthorized());
		const provided = encoder.encode(header);
		if (Mac.timingSafeEqual(provided, encoder.encode(human)))
			return Effect.provideService(effect, CurrentActor, "human");
		if (assistant !== undefined && Mac.timingSafeEqual(provided, encoder.encode(assistant)))
			return Effect.provideService(effect, CurrentActor, "assistant");
		return Effect.fail(new Unauthorized());
	});
