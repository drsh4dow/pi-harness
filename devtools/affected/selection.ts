import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Order from "effect/Order";
import * as Str from "effect/String";

import { type Graph, isCore, isTest } from "./graph.ts";

export type Selection =
	| { readonly kind: "all"; readonly reason: string }
	| { readonly kind: "tests"; readonly tests: ReadonlyArray<string> }
	| { readonly kind: "none" };

type All = Extract<Selection, { kind: "all" }>;

type Reach = Exclude<Selection, { kind: "none" }>;

const sharedConfigs = ["package.json", "bun.lock", "tsconfig.json", "bunfig.toml", "devtools/test.sh"];

const unreadByCoreTests = /^(?:docs\/(?!agents\/)|\.github\/|\.pi\/|README\.md$|LICENSE$|knip\.jsonc$)/u;

const isScenario = Str.endsWith(".scenario.ts");

const usersOf = (graph: Graph) => {
	const users = new Map<string, Array<string>>();

	graph.forEach((uses, file) => {
		Arr.forEach(uses, (used) => {
			users.set(used, [...(users.get(used) ?? []), file]);
		});
	});

	return users;
};

const reachedFrom = (users: ReadonlyMap<string, ReadonlyArray<string>>, start: string) => {
	const seen = new Set([start]);
	const queue = [start];

	for (const file of queue) {
		for (const user of users.get(file) ?? []) {
			if (!seen.has(user)) {
				seen.add(user);
				queue.push(user);
			}
		}
	}

	return [...seen];
};

const reachOf =
	(graph: Graph, users: ReadonlyMap<string, ReadonlyArray<string>>) =>
	(file: string): Reach => {
		if (Arr.contains(sharedConfigs, file)) {
			return { kind: "all", reason: `${file} is shared config` };
		}

		if (isCore(file) && isTest(file)) {
			return { kind: "tests", tests: graph.has(file) ? [file] : [] };
		}

		if (!graph.has(file) && !users.has(file)) {
			return unreadByCoreTests.test(file)
				? { kind: "tests", tests: [] }
				: { kind: "all", reason: `a core test may read ${file}` };
		}

		const tests = Arr.filter(reachedFrom(users, file), isTest);

		if (Arr.isReadonlyArrayNonEmpty(tests) || isScenario(file)) {
			return { kind: "tests", tests };
		}

		return { kind: "all", reason: `no test imports or names ${file}, so one may load it by a path the graph misses` };
	};

export const selectionOf = ({
	graph,
	changed,
}: {
	readonly graph: Graph;
	readonly changed: ReadonlyArray<string>;
}): Selection => {
	const reaches = Arr.map(changed, reachOf(graph, usersOf(graph)));
	const all = Arr.findFirst(reaches, (reach): reach is All => reach.kind === "all");

	if (Option.isSome(all)) {
		return all.value;
	}

	const tests = Arr.sort(
		Arr.dedupe(Arr.flatMap(reaches, (reach) => (reach.kind === "tests" ? reach.tests : []))),
		Order.String,
	);

	return Arr.isReadonlyArrayNonEmpty(tests) ? { kind: "tests", tests } : { kind: "none" };
};
