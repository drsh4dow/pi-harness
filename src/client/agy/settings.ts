import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Order from "effect/Order";
import * as Random from "effect/Random";
import * as Rec from "effect/Record";
import * as Schema from "effect/Schema";

const harnessSettings = { toolPermission: "always-proceed" } as const satisfies Readonly<Record<string, string>>;

class SettingsNotObject extends Schema.TaggedError<SettingsNotObject, { readonly brand: unique symbol }>()(
	"SettingsNotObject",
	{ file: Schema.String, why: Schema.String },
) {}

export const settingsNotObjectMessage = ({ file, why }: SettingsNotObject) =>
	`agy's settings file does not hold a JSON object (${why}), so pi cannot set its keys in it: fix or delete ${file}`;

const Settings = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Json), { space: 2 });

const decodeSettings = Schema.decodeEffect(Settings);

const encodeSettings = Schema.encodeEffect(Settings);

const settingsFolder = (home: string) => `${home}/.gemini/antigravity-cli`;

const readSettings = Effect.fn("readSettings")(function* (file: string) {
	const fs = yield* FileSystem.FileSystem;

	const text = yield* fs
		.readFileString(file)
		.pipe(Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed("{}")));

	return yield* Effect.mapError(decodeSettings(text), ({ message }) => SettingsNotObject.make({ file, why: message }));
});

export const refuseSettingsNotObject = (home: string) =>
	Effect.asVoid(readSettings(`${settingsFolder(home)}/settings.json`));

export const syncSettings = Effect.fn("syncSettings")(function* (home: string) {
	const fs = yield* FileSystem.FileSystem;
	const folder = settingsFolder(home);
	const file = `${folder}/settings.json`;
	const settings = yield* readSettings(file);

	if (Rec.every(harnessSettings, (value, key) => settings[key] === value)) {
		return;
	}

	const entries = Arr.sortWith(Rec.toEntries({ ...settings, ...harnessSettings }), ([key]) => key, Order.String);
	const json = yield* Effect.orDie(encodeSettings(Rec.fromEntries(entries)));
	const nonce = yield* Random.nextInt;
	const temporary = `${file}.${String(nonce)}.tmp`;

	yield* fs.makeDirectory(folder, { recursive: true });
	yield* fs.writeFileString(temporary, `${json}\n`, { mode: 0o600 }).pipe(
		Effect.andThen(fs.rename(temporary, file)),
		Effect.onError(() => Effect.ignore(fs.remove(temporary))),
	);
});
