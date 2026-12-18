import type * as NodeServices from "@effect/platform-node/NodeServices";
import type * as Effect from "effect/Effect";
import type * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";

export type Task<Value> = Effect.Effect<Value, Error, NodeServices.NodeServices | Scope.Scope>;

export type Model = "astra" | "opus" | "neon";

export type Row = Schema.JsonObject;

export type Files = Readonly<Record<string, string>>;

export type Pairs = Readonly<Record<string, readonly [string, string]>>;

export interface Call {
	readonly name: string;
	readonly args: Row;
	readonly id: string;
	readonly turn: number;
	readonly nested: boolean;
	paired: boolean;
	error: boolean;
	result: string;
	exit?: number;
	reads: Array<string>;
}

export interface Trial {
	readonly home: string;
	readonly repo: string;
	readonly out: string;
	readonly model: Model;
	readonly provider: string;
	readonly env: Record<string, string>;
	readonly base: string;
	readonly revision: string;
}

export interface Capture {
	readonly code: number;
	readonly stderr: string;
	readonly events: ReadonlyArray<Row>;
	readonly sessions: ReadonlyArray<Row>;
	readonly requests: ReadonlyArray<Row>;
	readonly discovery: ReadonlyArray<Row>;
}

export interface Run extends Trial {
	readonly requests: Array<Row>;
	sessions: ReadonlyArray<Row>;
	discovery: ReadonlyArray<Row>;
	calls: Array<Call>;
	starts: number;
	readonly reads: Set<string>;
	readonly replies: Array<string>;
	reply: string;
	head: string;
	user: string;
	early?: number;
}

export const begin = (project: Trial): Run => ({
	...project,
	requests: [],
	sessions: [],
	discovery: [],
	calls: [],
	starts: 0,
	reads: new Set(),
	replies: [],
	reply: "",
	head: "",
	user: "",
});

export interface Finding {
	readonly kind: "failed" | "inspect" | "interrupted";
	readonly message: string;
}

export const fail = (message: string): Finding => ({ kind: "failed", message });
export const inspect = (message: string): Finding => ({ kind: "inspect", message });

export type Check = (run: Run) => Task<ReadonlyArray<Finding>>;

export interface Case {
	readonly prompts: ReadonlyArray<string>;
	readonly files: Files;
	readonly timeout?: number;
	readonly need?: ReadonlyArray<string>;
	readonly ban?: ReadonlyArray<string>;
	readonly only?: ReadonlyArray<string>;
	readonly hidden?: ReadonlyArray<string>;
	readonly exclude?: ReadonlyArray<string>;
	readonly offered?: ReadonlyArray<string>;
	readonly allVisible?: boolean;
	readonly injection?: boolean;
	readonly writes?: ReadonlyArray<string>;
	readonly commits?: boolean;
	readonly check?: Check;
	readonly advance?: (run: Run, turn: number) => Task<ReadonlyArray<Finding>>;
}

export interface Options {
	readonly model: Model;
	readonly out: string;
	readonly slot: string;
	readonly setup?: (run: Run) => Task<void>;
	readonly inspect?: Check;
	readonly worker?: boolean;
	readonly abort?: boolean;
	readonly persistent?: boolean;
	readonly prompts?: ReadonlyArray<string>;
}

export type Execute = (options: Options) => Task<ReadonlyArray<Finding>>;
