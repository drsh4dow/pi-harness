import { expect } from "bun:test";

import * as Arr from "effect/Array";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Match from "effect/Match";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { type Routes, fakeTransport } from "#devtools/testing/index.ts";
import { exaLayerWith } from "./exa/index.ts";
import { type Charge, ExaCharges, type Page, PublicUrl, Web, webLayerWith } from "./index.ts";

export interface Row {
	readonly name: string;
	readonly routes: Routes;
	readonly expect: ReadonlyArray<string>;
	readonly absent?: ReadonlyArray<string>;
	readonly withExaKey?: boolean;
}

export interface ReadRow extends Row {
	readonly url: string;
}

const exaKey = (withExaKey: boolean) =>
	exaLayerWith(withExaKey ? Option.some(Redacted.make("test-key")) : Option.none());

const missingParts = (got: string, row: Row) => ({
	lacking: Arr.filter(row.expect, (part) => !Str.includes(part)(got)),
	unwanted: Arr.filter(row.absent ?? [], (part) => Str.includes(part)(got)),
});

class Charged extends Context.Service<Charged, { readonly charges: Effect.Effect<ReadonlyArray<Charge>> }>()(
	"pi-harness/client/web/web.fixture/Charged",
) {}

export const recordingCharges: Layer.Layer<ExaCharges | Charged> = Ref.make<ReadonlyArray<Charge>>([]).pipe(
	Effect.map((charges) =>
		Layer.merge(
			Layer.succeed(ExaCharges, { record: (charge) => Ref.update(charges, Arr.append(charge)) }),
			Layer.succeed(Charged, { charges: Ref.get(charges) }),
		),
	),
	Layer.unwrap,
);

export const recordedCharges = Effect.flatMap(Charged, ({ charges }) => charges);

export const webFor = ({ routes, withExaKey }: Pick<Row, "routes" | "withExaKey">) =>
	Layer.provideMerge(
		webLayerWith({ transport: fakeTransport(routes), exa: exaKey(withExaKey ?? false) }),
		recordingCharges,
	);

export const checkRow =
	<Case extends Row>(outcome: (row: Case) => Effect.Effect<string, never, Web>) =>
	(row: Case) => {
		const check = Effect.map(outcome(row), (got) => {
			expect(missingParts(got, row)).toEqual({ lacking: [], unwanted: [] });
		});

		return check.pipe(Effect.provide(webFor(row)), Effect.runPromise);
	};

const bodyView = (page: Page) =>
	Match.valueTags(page.body, {
		Markdown: ({ text }) => text,
		File: ({ mime, bytes, markdown: text }) =>
			`${mime} ${String(bytes.length)} bytes\n${Option.getOrElse(text, () => "no markdown")}`,
	});

const view = (page: Page) =>
	Arr.join(
		[
			`via ${page.via}`,
			`final ${page.finalUrl}`,
			`title ${Option.getOrElse(page.title, () => "-")}`,
			...Option.toArray(page.caveat),
			bodyView(page),
		],
		"\n",
	);

export const readOutcome = (url: string) =>
	Schema.decodeEffect(PublicUrl)(url).pipe(
		Effect.orDie,
		Effect.flatMap((target) => Effect.flatMap(Web, (web) => web.read(target))),
		Effect.match({ onFailure: ({ kind, message }) => `${kind}: ${message}`, onSuccess: view }),
	);

export const readRow = checkRow((row: ReadRow) => readOutcome(row.url));
