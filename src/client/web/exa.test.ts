import { expect, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Str from "effect/String";
import * as TestClock from "effect/testing/TestClock";

import type { Reply } from "#devtools/testing/index.ts";
import type { Charge } from "./index.ts";
import { exaContents } from "./sites.ts";
import { inTurn, markdown, plain, prose } from "./transport.fixture.ts";
import { type ReadRow, readOutcome, readRow, recordedCharges, webFor } from "./web.fixture.ts";

const broken = () => new Response("", { status: 500 });

const exaCopy = () =>
	Response.json({ results: [{ url: "https://docs.example/broken", title: "Exa", text: prose("Exa") }] });

const brokenWithExa = (contents: Reply) =>
	Layer.provideMerge(
		webFor({
			withExaKey: true,
			routes: { "GET https://docs.example/broken": broken, "POST https://api.exa.ai/contents": contents },
		}),
		TestClock.layer(),
	);

const endless = brokenWithExa(() => new Response(new ReadableStream()));

const busyOnce = brokenWithExa(inTurn([() => new Response("", { status: 503 }), exaCopy]));

const silentOnce = brokenWithExa(inTurn([() => new Response(new ReadableStream()), exaCopy]));

const freshCopy = (body: string) =>
	Str.includes('"maxAgeHours":1,')(body) ? exaCopy() : new Response("", { status: 400 });

const readAfterTenMinutes = Effect.gen(function* () {
	const reading = yield* Effect.forkChild(readOutcome("https://docs.example/broken"));

	yield* TestClock.adjust("10 minutes");

	return yield* Fiber.join(reading);
});

test("an Exa answer whose body never ends gives up after 30 s", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const got = yield* readAfterTenMinutes;

			expect(got).toContain("https://api.exa.ai/contents: no answer in 30 s");
		}).pipe(Effect.provide(endless)),
	));

test("Exa is asked again after it answers 503", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const got = yield* readAfterTenMinutes;

			expect(got).toContain("via exa");
		}).pipe(Effect.provide(busyOnce)),
	));

test("Exa is asked again after it sends no answer in 30 s", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			const got = yield* readAfterTenMinutes;

			expect(got).toContain("via exa");
		}).pipe(Effect.provide(silentOnce)),
	));

const huge = plain(Str.repeat(26 * 1024 * 1024)("x"));

test.each<ReadRow>([
	{
		name: "an Exa answer over 25 MB is refused, and Exa is not asked again",
		url: "https://docs.example/broken",
		withExaKey: true,
		routes: {
			"GET https://docs.example/broken": broken,
			"POST https://api.exa.ai/contents": inTurn([huge, exaCopy]),
		},
		expect: ["https://api.exa.ai/contents is over 25 MB"],
		absent: ["via exa"],
	},
	{
		name: "Exa is asked for a copy crawled within the last hour",
		url: "https://docs.example/broken",
		withExaKey: true,
		routes: {
			"GET https://docs.example/broken": broken,
			"POST https://api.exa.ai/contents": freshCopy,
		},
		expect: ["via exa"],
	},
])("$name", readRow);

const exaCopyCosting = (text: string) => () =>
	Response.json({ results: [{ url: "https://docs.example/page", text }], costDollars: { total: 0.002 } });

const contentsCharge: ReadonlyArray<Charge> = [{ endpoint: "contents", usd: 0.002 }];

const thinPage = markdown(`# Thin\n\n${Str.repeat(30)("Thin page. ")}`);

const chargeRows = [
	{
		name: "Exa's copy that comes back records its charge",
		page: broken,
		exa: exaCopyCosting(prose("Exa")),
		expect: "via exa",
		charges: contentsCharge,
	},
	{
		name: "Exa's empty copy records its charge though the read fails",
		page: broken,
		exa: exaCopyCosting(""),
		expect: "exa: nothing there",
		charges: contentsCharge,
	},
	{
		name: "Exa's bot check records its charge though the direct page comes back",
		page: thinPage,
		exa: exaCopyCosting("Just a moment..."),
		expect: "via direct",
		charges: contentsCharge,
	},
	{
		name: "Exa's copy shorter than a thin direct page records its charge though the direct page comes back",
		page: thinPage,
		exa: exaCopyCosting("Thin."),
		expect: "via direct",
		charges: contentsCharge,
	},
	{
		name: "a direct page that comes back records no charge, since Exa is not asked",
		page: markdown(`# Whole\n\n${prose("Whole")}`),
		exa: exaCopyCosting(prose("Exa")),
		expect: "via direct",
		charges: [],
	},
] as const;

test.each(chargeRows)("$name", (row) => {
	const routes = { "GET https://docs.example/page": row.page, "POST https://api.exa.ai/contents": row.exa };
	const web = webFor({ withExaKey: true, routes });

	return Effect.runPromise(
		Effect.gen(function* () {
			const got = yield* readOutcome("https://docs.example/page");
			const charges = yield* recordedCharges;

			expect({ shows: Str.includes(row.expect)(got), charges }).toEqual({ shows: true, charges: row.charges });
		}).pipe(Effect.provide(web)),
	);
});

const exaClaimRows = [
	["https://bun.sh/docs?q=bun", true],
	["https://shop.example/?design=red&keyword=bun&monkey=1", true],
	["https://bucket.example/a?X-Amz-Signature=x", false],
	["https://bucket.example/a?x-goog-signature=x", false],
	["https://bucket.example/a?Expires=1", false],
	["https://cdn.example/a?sig=x", false],
	["https://cdn.example/a?Signature=x", false],
	["https://app.example/?token=x", false],
	["https://app.example/?KEY=x", false],
	["https://app.example/?api_key=x", false],
	["https://app.example/?access_key=x", false],
	["https://app.example/?secret=x", false],
	["https://app.example/?client_secret=x", false],
	["https://app.example/?password=x", false],
	["https://app.example/?auth=x", false],
	["https://app.example/callback?code=x", false],
	["https://app.example/?session=x", false],
	["https://app.example/?jwt=x", false],
	["https://app.example/?otp=x", false],
	["https://app.example/?access_token=x", false],
	["https://app.example/?id_token=x", false],
	["https://app.example/?refresh_token=x", false],
	["https://app.example/?apikey=x", false],
	["https://app.example/?api-key=x", false],
	["https://app.example/?private_token=x", false],
	["https://app.example/?pub_secret=x", false],
	["https://app.example/?clientSecret=x", false],
	["https://app.example/?X-Amz-Credential=x", false],
	["https://app.example/callback#access_token=x&state=y", false],
	["https://app.example/callback#state=y&clientSecret=x", false],
	["https://docs.example/#/guide/setup?id=keyword", true],
	["https://docs.example/guide#key-concepts", true],
	["https://docs.example/auth#using-an-api-key", true],
	["https://docs.example/#session-management", true],
	["https://docs.example/#/settings/api-key", true],
	...Arr.map(
		[
			"pwd",
			"passwd",
			"authorization",
			"authkey",
			"rlkey",
			"resourcekey",
			"accesskey",
			"authtoken",
			"apitoken",
			"sessionid",
			"ACCESSTOKEN",
			"JWTToken",
			"auth[token]",
			"key2",
			"hmac",
			"ticket",
			"user_pwd",
			"adminPwd",
			"x-hmac",
			"hmac_sha256",
			"serviceTicket",
			"passcode",
			"passphrase",
			"PHPSESSID",
			"sid",
			"sessid",
		],
		(name) => [`https://share.example/f?${name}=x`, false] as const,
	),
] as const;

const exaClaims = Arr.map(exaClaimRows, ([url, claimed]) => ({ url, claimed, may: claimed ? "may" : "may not" }));

test.each(exaClaims)("Exa $may read $url", ({ url, claimed }) => {
	expect(exaContents.claims(new URL(url))).toBe(claimed);
});
