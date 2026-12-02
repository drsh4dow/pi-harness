import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Str from "effect/String";

const stateCap = 24_000;

export interface FormatProblem {
	readonly line: number;
	readonly message: string;
}

export interface Check {
	readonly problems: (file: Uint8Array) => ReadonlyArray<FormatProblem>;
	readonly fix: string;
}

interface Line {
	readonly number: number;
	readonly text: string;
	readonly fenced: boolean;
	readonly section: Option.Option<string>;
}

const waitingSection = "## Waiting on you";
const fenceLine = /^\s*(?<marker>`{3,}|~{3,})\s*(?<info>.*)$/u;
const boldLead = /^- \*\*.+?\*\*/u;
const datedHeading = /^#{2,}\s.*\d{4}-\d{2}-\d{2}/u;
const newline = 10;

const bytes = (count: number) => `${count.toLocaleString("en-US")} bytes`;

const closes = (marker: string, text: string) => {
	const groups = fenceLine.exec(text)?.groups;

	return groups?.["info"] === "" && Str.startsWith(marker)(groups["marker"] ?? "");
};

interface Scan {
	readonly fence: Option.Option<string>;
	readonly section: Option.Option<string>;
}

const scanLine = ({ fence, section }: Scan, text: string, index: number): [Scan, Line] => {
	const opened = Option.fromNullishOr(fenceLine.exec(text)?.groups?.["marker"]);
	const fenced = Option.isSome(fence) || Option.isSome(opened);
	const here = !fenced && Str.startsWith("## ")(text) ? Option.some(Str.trimEnd(text)) : section;

	const next = Option.match(fence, {
		onNone: () => opened,
		onSome: (marker) => (closes(marker, text) ? Option.none() : fence),
	});

	return [
		{ fence: next, section: here },
		{ number: index + 1, text, fenced, section: here },
	];
};

const linesOf = (file: Uint8Array): ReadonlyArray<Line> =>
	Arr.mapAccum(
		Str.split("\n")(new TextDecoder().decode(file)),
		{ fence: Option.none(), section: Option.none() } satisfies Scan,
		scanLine,
	)[1];

const sizeProblems = (file: Uint8Array): ReadonlyArray<FormatProblem> => {
	if (file.length <= stateCap) {
		return [];
	}

	const line = Arr.filter([...file.subarray(0, stateCap)], (byte) => byte === newline).length + 1;

	return [
		{
			line,
			message: `the file is ${bytes(file.length)}, over the cap of ${bytes(stateCap)}, and this line crosses it`,
		},
	];
};

const datedProblems = (lines: ReadonlyArray<Line>) =>
	Arr.map(
		Arr.filter(lines, ({ text, fenced }) => !fenced && datedHeading.test(text)),
		({ number, text }): FormatProblem => ({
			line: number,
			message: `"${Str.trim(text)}" heads a dated section. Dated history goes to decisions.tsv`,
		}),
	);

const isUnledBullet = ({ text, fenced, section }: Line) =>
	!fenced && Option.contains(section, waitingSection) && Str.startsWith("- ")(text) && !boldLead.test(text);

const waitingProblems = (lines: ReadonlyArray<Line>) =>
	Arr.map(Arr.filter(lines, isUnledBullet), ({ number, text }): FormatProblem => ({
		line: number,
		message: `"${Str.trim(text)}" is a bullet under ${waitingSection} with no bold lead`,
	}));

export const checks = new Map<string, Check>([
	[
		"STATE.md",
		{
			problems: (file) => {
				const lines = linesOf(file);

				return [...sizeProblems(file), ...datedProblems(lines), ...waitingProblems(lines)];
			},
			fix: `STATE.md holds at most ${bytes(stateCap)}, because you take the whole file back at every compaction. Dated history and settled decisions go to the decision trail, decisions.tsv. Under ${waitingSection}, every top-level bullet is one item that opens with a bold lead: "- **<what the human must do>.** <what you did meanwhile, and what the human can say to change it>". Indent a line to keep it inside the item above.`,
		},
	],
]);
