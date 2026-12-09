import * as Option from "effect/Option";

export const fakePiEvents = <Handlers extends object>() => {
	const handlers: Partial<Handlers> = {};

	return {
		on: <Name extends keyof Handlers>(event: Name, handler: Handlers[Name]) => {
			handlers[event] = handler;
		},
		handlerOf: <Name extends keyof Handlers>(event: Name) =>
			Option.getOrThrow(Option.fromUndefinedOr(handlers[event])),
	};
};
