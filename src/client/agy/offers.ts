import { uuidv7 } from "@earendil-works/pi-ai/utils/uuid";
import * as Arr from "effect/Array";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Function from "effect/Function";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

import { writeAtomic } from "#src/client/files/index.ts";

const Key = Schema.String.check(Schema.isPattern(/^(?:skill|playbook|principle):[^:\s/]+$/u));

export const Receipt = Schema.Struct({
	version: Schema.Literal(1),
	launchId: Schema.NonEmptyString,
	piSessionId: Schema.NonEmptyString,
	startedAt: Schema.String,
	role: Schema.Literals(["root", "worker"]),
	keys: Schema.Array(Key),
});

export type Receipt = typeof Receipt.Type;

const suffix = ".offers.json";

export const offerReceiptPath: {
	(launchId: string): (logFile: string) => string;
	(logFile: string, launchId: string): string;
} = Function.dual(2, (logFile: string, launchId: string) => `${logFile}.${launchId}${suffix}`);

const logOf = (file: string) => Str.replace(/\.[^./]+$/u, "")(Str.slice(0, -suffix.length)(file));

export const offerReceiptsByLog = (files: ReadonlyArray<string>) =>
	Arr.groupBy(Arr.filter(files, Str.endsWith(suffix)), logOf);

export const offerEnv = ({ logFile, piSessionId }: { readonly logFile: string; readonly piSessionId: string }) => {
	const launchId = uuidv7();

	return {
		PI_AGY_LAUNCH_ID: launchId,
		PI_AGY_PI_SESSION_ID: piSessionId,
		PI_AGY_STARTED_AT: DateTime.formatIso(DateTime.nowUnsafe()),
		PI_AGY_RECEIPT_PATH: offerReceiptPath(logFile, launchId),
	};
};

const encode = Schema.encodeEffect(Schema.fromJsonString(Receipt));

export const writeAgyOffers = Effect.fn("writeAgyOffers")(function* (
	env: Readonly<Record<string, string | undefined>>,
	role: Receipt["role"],
	keys: Receipt["keys"],
) {
	const launchId = env["PI_AGY_LAUNCH_ID"];
	const piSessionId = env["PI_AGY_PI_SESSION_ID"];
	const startedAt = env["PI_AGY_STARTED_AT"];
	const path = env["PI_AGY_RECEIPT_PATH"];

	if (launchId === undefined || piSessionId === undefined || startedAt === undefined || path === undefined) {
		return;
	}

	const text = yield* encode({ version: 1, launchId, piSessionId, startedAt, role, keys });

	yield* writeAtomic({ path, text, mode: 0o600 });
}, Effect.ignore);
