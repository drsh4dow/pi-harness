import { uuidv7 } from "@earendil-works/pi-ai/utils/uuid";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { writeAtomic } from "#src/client/files/index.ts";

export const offerEnv = ({ logFile, piSessionId }: { readonly logFile: string; readonly piSessionId: string }) => {
	const launchId = uuidv7();

	return {
		PI_AGY_LAUNCH_ID: launchId,
		PI_AGY_PI_SESSION_ID: piSessionId,
		PI_AGY_STARTED_AT: DateTime.formatIso(DateTime.nowUnsafe()),
		PI_AGY_RECEIPT_PATH: `${logFile}.${launchId}.offers.json`,
	};
};

const encode = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

export const writeAgyOffers = Effect.fn("writeAgyOffers")(function* (
	env: Readonly<Record<string, string | undefined>>,
	role: "root" | "worker",
	keys: ReadonlyArray<string>,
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
