import * as Arr from "effect/Array";
import * as Option from "effect/Option";

import type { GuideFile } from "#src/features/loaded/index.ts";
import type { GuideEvent } from "./events.ts";

export interface Moment {
	readonly fired: ReadonlyArray<GuideEvent>;
	readonly fitting: ReadonlyArray<GuideFile>;
	readonly inContext: ReadonlySet<string>;
	readonly blocked: ReadonlySet<string>;
}

export interface Held {
	readonly events: ReadonlyArray<GuideEvent>;
	readonly guides: ReadonlyArray<GuideFile>;
}

const dueFor = (event: GuideEvent, { fitting, inContext }: Moment) =>
	Arr.flatMap(event.guides, (name) =>
		inContext.has(name) ? [] : Arr.filter(fitting, (guide) => guide.name === name),
	);

export const heldBack = (moment: Moment): Option.Option<Held> => {
	const held = Arr.filter(
		moment.fired,
		(event) => event.blocks && !moment.blocked.has(event.name) && dueFor(event, moment).length > 0,
	);

	return Arr.isReadonlyArrayNonEmpty(held)
		? Option.some({
				events: held,
				guides: Arr.dedupeWith(
					Arr.flatMap(held, (event) => dueFor(event, moment)),
					(one, other) => one.name === other.name,
				),
			})
		: Option.none();
};

export const reasonOf = ({ events, guides }: Held) =>
	Arr.join(
		[
			`The harness held this call back once: it is a guide event (${Arr.join(
				Arr.map(events, ({ name }) => name),
				", ",
			)}), and guides written for it are not in your context yet.`,
			`Read each of them in full, and the files it points to: ${Arr.join(
				Arr.map(guides, ({ name, path }) => `${name} (${path})`),
				", ",
			)}.`,
			"Then run the same call again. It will not be held back a second time in this context.",
		],
		"\n",
	);
