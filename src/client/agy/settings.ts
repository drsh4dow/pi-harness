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
	{ file: Schema.String },
) {}

export const settingsNotObjectMessage = ({ file }: SettingsNotObject) =>
	`agy's settings file does not hold a JSON object, so pi cannot set its keys in it: fix or delete ${file}`;

const Settings = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Json), { space: 2 });

const decodeSettings = Schema.decodeEffect(Settings);

const encodeSettings = Schema.encodeEffect(Settings);

export const syncSettings = Effect.fn("syncSettings")(function* (home: string) {
	const fs = yield* FileSystem.FileSystem;
	const folder = `${home}/.gemini/antigravity-cli`;
	const file = `${folder}/settings.json`;

	const text = yield* fs
		.readFileString(file)
		.pipe(Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed("{}")));

	const settings = yield* Effect.mapError(decodeSettings(text), () => SettingsNotObject.make({ file }));

	if (Arr.every(Rec.toEntries(harnessSettings), ([key, value]) => settings[key] === value)) {
		return;
	}

	const entries = Arr.sortWith(Rec.toEntries({ ...settings, ...harnessSettings }), ([key]) => key, Order.String);
	const json = yield* Effect.orDie(encodeSettings(Rec.fromEntries(entries)));
	const nonce = yield* Random.nextInt;
	const temporary = `${file}.${String(nonce)}.tmp`;

	yield* fs.makeDirectory(folder, { recursive: true });
	yield* fs.writeFileString(temporary, `${json}\n`, { mode: 0o600 });
	yield* fs.rename(temporary, file);
});
