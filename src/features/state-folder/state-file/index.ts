import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Str from "effect/String";

const stateCap = 24_000;

export interface FormatProblem {
	readonly line: number;
	readonly message: string;
}

interface Line {
	readonly number: number;
	readonly text: string;
	readonly fenced: boolean;
	readonly section: Option.Option<string>;
}

const waitingSection = "## Waiting on you";

const stateSections = [
	"## Destination",
	"## Standing instructions",
	waitingSection,
	"## Decisions in force",
	"## Steps",
	"## Status",
];

export const stateTemplate = Arr.join(
	Arr.map(stateSections, (heading) => `${heading}\n\n`),
	"",
);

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

interface Heading {
	readonly line: number;
	readonly heading: string;
	readonly rank: number;
}

const headingsOf = (lines: ReadonlyArray<Line>): ReadonlyArray<Heading> =>
	Arr.getSomes(
		Arr.map(lines, ({ number, text, fenced }) => {
			const heading = Str.trimEnd(text);
			const rank = stateSections.indexOf(heading);

			return fenced || rank === -1 ? Option.none() : Option.some({ line: number, heading, rank });
		}),
	);

const missingProblems = (headings: ReadonlyArray<Heading>) =>
	Arr.map(
		Arr.filter(stateSections, (section) => !Arr.some(headings, ({ heading }) => heading === section)),
		(section): FormatProblem => ({ line: 1, message: `the file has no "${section}" heading` }),
	);

const orderProblems = (headings: ReadonlyArray<Heading>) => {
	const firsts = Arr.dedupeWith(headings, (one, other) => one.heading === other.heading);

	return Arr.getSomes(
		Arr.map(firsts, ({ line, heading, rank }, index) =>
			Option.map(
				Arr.findFirst(Arr.take(firsts, index), (before) => before.rank > rank),
				(before): FormatProblem => ({
					line,
					message: `"${heading}" comes after "${before.heading}", but belongs before it`,
				}),
			),
		),
	);
};

export const stateCheck = {
	problems: (file: Uint8Array): ReadonlyArray<FormatProblem> => {
		const lines = linesOf(file);
		const headings = headingsOf(lines);

		return [
			...sizeProblems(file),
			...missingProblems(headings),
			...orderProblems(headings),
			...datedProblems(lines),
			...waitingProblems(lines),
		];
	},
	fix: (): string =>
		`STATE.md holds at most ${bytes(stateCap)}, because you take the whole file back at every compaction. Dated history and settled decisions go to the decision trail, decisions.tsv. Under ${waitingSection}, every top-level bullet is one item that opens with a bold lead: "- **<what the human must do>.** <what you did meanwhile, and what the human can say to change it>". Indent a line to keep it inside the item above. With nothing waiting, write \`Nothing waits on you.\` as a plain line under ${waitingSection}. The file holds these sections in this order, with other headings and text free to sit between them:\n\n${stateTemplate}`,
};
