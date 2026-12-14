import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Str from "effect/String";

const cap = 24_000;

export const stateRoot = (home: string) => `${home}/.local/state/pi-agent`;

const outsideFences = (text: string) => {
	let fence = "";

	const lines = Arr.filter(Str.split(/\r?\n/u)(text), (line) => {
		const marker = /^ {0,3}(?<fence>`{3,}|~{3,})\s*(?<info>.*)$/u.exec(line)?.groups;

		if (fence === "") {
			fence = marker?.["fence"] ?? "";

			return marker === undefined;
		}

		if (marker?.["info"] === "" && Str.startsWith(fence)(marker["fence"] ?? "")) {
			fence = "";
		}

		return false;
	});

	return Arr.join(lines, "\n");
};

export const validFolder = (home: string) => (folder: string) => {
	const prefix = `${stateRoot(home)}/`;
	const relative = Str.slice(prefix.length)(folder);

	return (
		Str.startsWith("/")(home) &&
		Str.startsWith(prefix)(folder) &&
		/^[^/\p{Cc}]+(?:\/[^/\p{Cc}]+)+$/u.test(relative) &&
		!/(?:^|\/)\.{1,2}(?:\/|$)/u.test(relative)
	);
};

export const readState = Effect.fn("readState")(
	function* (home: string, folder: string) {
		if (!validFolder(home)(folder)) {
			return yield* Effect.fail(`Expected project/work under ${stateRoot(home)}, got ${folder}`);
		}

		const fs = yield* FileSystem.FileSystem;
		const path = `${folder}/STATE.md`;
		const root = stateRoot(home);
		const names = Str.split("/")(Str.slice(root.length + 1)(folder));

		const infoAt = (target: string) =>
			fs.lstat(target).pipe(
				Effect.asSome,
				Effect.catchReason("PlatformError", "NotFound", () => Effect.succeedNone),
			);

		const directories = Arr.scan(names, root, (parent, name) => `${parent}/${name}`);

		for (const dir of directories) {
			const info = yield* infoAt(dir);

			if (Option.isNone(info)) {
				return Option.none<string>();
			}

			if (info.value.type !== "Directory") {
				return yield* Effect.fail(`${dir} must be a directory, not ${info.value.type}`);
			}
		}

		const file = yield* infoAt(path);

		if (Option.isNone(file)) {
			return Option.none<string>();
		}

		if (file.value.type !== "File") {
			return yield* Effect.fail(`${path} must be a regular file, not ${file.value.type}`);
		}

		if (file.value.size > cap) {
			return yield* Effect.fail(
				`${path} is ${String(file.value.size)} bytes. Preserve the agreement and shorten the record to ${String(cap)} bytes for compaction.`,
			);
		}

		const text = yield* fs.readFileString(path);

		if (Str.isEmpty(Str.trim(text))) {
			return yield* Effect.fail(`${path} is empty`);
		}

		const unfenced = outsideFences(text);

		if (/^## Progress\s*$/mu.test(unfenced) && !/^## (?:Agreement|Destination)\s*$/mu.test(unfenced)) {
			return yield* Effect.fail(
				`${path} has progress but no agreement. Recover the agreement from the original exchange.`,
			);
		}

		return Option.some(text);
	},
	Effect.mapError((error) => (Str.isString(error) ? error : error.message)),
);
