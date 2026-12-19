import * as DateTime from "effect/DateTime";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Str from "effect/String";

export const FastMode = Schema.Union([
	Schema.Struct({ kind: Schema.Literal("off") }),
	Schema.Struct({ kind: Schema.Literal("session") }),
	Schema.Struct({ kind: Schema.Literal("until"), deadline: Schema.Finite }),
]);

export type FastMode = typeof FastMode.Type;

interface FastCommand {
	readonly mode: FastMode;
	readonly args: string;
	readonly now: number;
}

interface FastReply {
	readonly kind: "ok" | "error";
	readonly mode: FastMode;
	readonly message: string;
}

const off: FastMode = { kind: "off" };

export const currentFastMode = ({ mode, now }: Pick<FastCommand, "mode" | "now">): FastMode =>
	mode.kind === "until" &&
	!(Number.isFinite(now) && mode.deadline > now && Option.isSome(DateTime.make(mode.deadline)))
		? off
		: mode;

const status = (mode: FastMode, zone?: DateTime.TimeZone): FastReply => {
	if (mode.kind === "off") {
		return { kind: "ok", mode, message: "Fast mode is off." };
	}

	if (mode.kind === "session") {
		return { kind: "ok", mode, message: "Fast mode is on for this session." };
	}

	const at = DateTime.makeZonedUnsafe(mode.deadline, { timeZone: zone ?? DateTime.zoneMakeLocal() });
	const end = at.pipe(DateTime.formatIsoOffset, Str.replace("T", " "));

	return { kind: "ok", mode, message: `Fast mode is on until ${end}.` };
};

const error = (mode: FastMode, message: string): FastReply => ({ kind: "error", mode, message });

const offsetHours: ReadonlyMap<string, number> = new Map([
	["UTC", 0],
	["AST", -4],
	["ADT", -3],
	["EST", -5],
	["EDT", -4],
	["CST", -6],
	["CDT", -5],
	["MST", -7],
	["MDT", -6],
	["PST", -8],
	["PDT", -7],
	["AKST", -9],
	["AKDT", -8],
	["HST", -10],
	["HAST", -10],
	["HADT", -9],
]);

const minuteMs = 60_000;
const hourMs = 60 * minuteMs;

const zoneOf = (name: string | undefined): Option.Option<DateTime.TimeZone> => {
	if (name === undefined) {
		return Option.some(DateTime.zoneMakeLocal());
	}

	const offset = offsetHours.get(Str.toUpperCase(name));

	if (offset !== undefined) {
		return Option.some(DateTime.zoneMakeOffset(offset * hourMs));
	}

	return Str.includes("/")(name) ? DateTime.zoneMakeNamed(name) : Option.none();
};

const until = /^until\s+(?<hour>[01]?\d|2[0-3]):(?<minute>[0-5]\d)(?:\s+(?<zone>\S+))?$/iu;

const untilToday = ({ mode, args, now }: FastCommand): FastReply => {
	const clock = until.exec(args)?.groups;

	if (clock === undefined) {
		return error(mode, "Use /fast, /fast off, /fast status, /fast 30m, /fast 2h or /fast until HH:MM [zone].");
	}

	const zone = zoneOf(clock["zone"]);

	if (Option.isNone(zone)) {
		return error(mode, "Unknown time zone. Use UTC, a US abbreviation like PST or a name like America/Los_Angeles.");
	}

	const timeZone = zone.value;
	const { year, month, day } = DateTime.makeUnsafe(now).pipe(DateTime.setZone(timeZone), DateTime.toParts);

	const end = DateTime.makeZoned(
		{ year, month, day, hour: Number(clock["hour"]), minute: Number(clock["minute"]) },
		{ timeZone, adjustForTimeZone: true, disambiguation: "reject" },
	);

	if (Option.isNone(end)) {
		return error(mode, "That time is skipped or occurs twice today. Choose a different time or a duration.");
	}

	const deadline = DateTime.toEpochMillis(end.value);

	return deadline > now
		? status({ kind: "until", deadline }, timeZone)
		: error(mode, "That time has passed today. Choose a later time or a duration.");
};

const duration = /^(?<amount>\d+)(?<unit>[hm])$/u;

export const applyFast = ({ mode, args, now }: FastCommand): FastReply => {
	const command = Str.toLowerCase(Str.trim(args));

	if (command === "off") {
		return status(off);
	}

	if (Option.isNone(DateTime.make(now))) {
		return error(mode, "Cannot determine the current time.");
	}

	if (command === "") {
		return status(currentFastMode({ mode, now }).kind === "off" ? { kind: "session" } : off);
	}

	if (command === "status") {
		return status(currentFastMode({ mode, now }));
	}

	const span = duration.exec(command)?.groups;

	if (span === undefined) {
		return untilToday({ mode, args: command, now });
	}

	const millis = Number(span["amount"]) * (span["unit"] === "h" ? hourMs : minuteMs);

	return millis > 0 && millis <= 24 * hourMs && Option.isSome(DateTime.make(now + millis))
		? status({ kind: "until", deadline: now + millis })
		: error(mode, "Choose a duration between 1m and 24h.");
};
