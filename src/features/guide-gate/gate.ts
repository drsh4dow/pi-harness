import * as Arr from "effect/Array";
import * as Option from "effect/Option";

import type { GuideEvent } from "./events.ts";

export interface Moment {
	readonly fired: ReadonlyArray<GuideEvent>;
	readonly listed: ReadonlySet<string>;
	readonly inContext: ReadonlySet<string>;
	readonly blocked: ReadonlySet<string>;
}

export interface Held {
	readonly events: ReadonlyArray<GuideEvent>;
	readonly guides: ReadonlyArray<string>;
}

const dueFor = (event: GuideEvent, { listed, inContext }: Moment) =>
	Arr.filter(event.guides, (guide) => listed.has(guide) && !inContext.has(guide));

export const heldBack = (moment: Moment): Option.Option<Held> => {
	const held = Arr.filter(
		moment.fired,
		(event) => event.blocks && !moment.blocked.has(event.name) && dueFor(event, moment).length > 0,
	);

	return Arr.isReadonlyArrayNonEmpty(held)
		? Option.some({ events: held, guides: Arr.dedupe(Arr.flatMap(held, (event) => dueFor(event, moment))) })
		: Option.none();
};

export const reasonOf = ({
	held: { events, guides },
	pathOf,
}: {
	readonly held: Held;
	readonly pathOf: (guide: string) => Option.Option<string>;
}) => {
	const named = Arr.map(guides, (guide) =>
		Option.match(pathOf(guide), { onNone: () => guide, onSome: (path) => `${guide} (${path})` }),
	);

	return Arr.join(
		[
			`The harness held this call back once: it is a guide event (${Arr.join(
				Arr.map(events, ({ name }) => name),
				", ",
			)}), and guides written for it are listed in your prompt but not in your context.`,
			`Read each of them in full, and the files it points to: ${Arr.join(named, ", ")}.`,
			"Then run the same call again. It will not be held back a second time in this context.",
		],
		"\n",
	);
};
