import { afterAll, beforeAll, test } from "bun:test";

import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Rec from "effect/Record";

import { Design } from "#src/client/pi/index.ts";
import { type BriefRow, handed, refused, runBriefRow } from "#src/features/owned-work/brief.fixture.ts";
import { designChoice } from "./brief.ts";

const folder = `${Bun.env["TMPDIR"] ?? "/tmp"}/owned-work-design-test-${String(process.pid)}`;

const sketches = {
	"sketch.md": "# Retry cap\n\n## Dispute resolution\n\nNone.\n\n## Synthesis decision\n\nBase: one.\n",
	"crlf.md": "# Retry cap\r\n\r\n## Dispute resolution\r\n\r\nNone.\r\n\r\n## Synthesis decision\r\n",
	"undecided.md": "# Retry cap\n\n## Dispute resolution\n\nNone.\n",
	"undisputed.md": "# Retry cap\n\n## Synthesis decision\n\nBase: one.\n",
	"draft.md": "# Retry cap\n\nNo decision yet.\n",
	"indented.md": "# Retry cap\n\n## Dispute resolution\n\nNone.\n\n  ## Synthesis decision\n\nBase: one.\n",
	"prose.md":
		"# Retry cap\n\nA later ## Synthesis decision heading goes here, after a ## Dispute resolution heading.\n",
};

beforeAll(() => Promise.all(Arr.map(Rec.toEntries(sketches), ([file, text]) => Bun.write(`${folder}/${file}`, text))));

afterAll(() => Effect.runPromise(Effect.promise(() => Bun.$`rm -rf ${folder}`.quiet())));

const designRows: ReadonlyArray<BriefRow> = [
	{
		name: "an owner call that names no design is a tool error that offers a sketch path or yours, and starts nothing",
		call: { name: "m", message: "m", role: "owner", model: "quick" },
		expect: refused(`name a \`design\` for an owner: ${designChoice}`),
	},
	{
		name: "an owner handed a sketch that holds its synthesis decision builds to it, resolved against the caller's folder",
		call: { name: "m", message: "m", role: "owner", model: "quick", design: "sketch.md" },
		caller: { cwd: folder },
		expect: handed({ role: "owner", cwd: folder, design: Design.cases.Sketch.make({ path: `${folder}/sketch.md` }) }),
	},
	{
		name: "a design sketch that does not exist is a tool error",
		call: { name: "m", message: "m", role: "owner", model: "quick", design: `${folder}/missing.md` },
		expect: refused(`cannot read design sketch ${folder}/missing.md: NotFound`),
	},
	{
		name: "an owner handed a sketch with CRLF line ends builds to it",
		call: { name: "m", message: "m", role: "owner", model: "quick", design: `${folder}/crlf.md` },
		expect: handed({ role: "owner", design: Design.cases.Sketch.make({ path: `${folder}/crlf.md` }) }),
	},
	{
		name: "an owner whose design is yours needs no sketch file",
		call: { name: "m", message: "m", role: "owner", model: "quick", design: "yours" },
		expect: handed({ role: "owner", design: Design.cases.Yours.make({}) }),
	},
	...Arr.map(
		[
			{ file: "undecided.md", heading: "## Synthesis decision", lacks: "its synthesis decision" },
			{ file: "undisputed.md", heading: "## Dispute resolution", lacks: "its dispute resolution" },
			{ file: "draft.md", heading: "## Synthesis decision", lacks: "both headings" },
			{ file: "indented.md", heading: "## Synthesis decision", lacks: "an unindented synthesis decision" },
			{ file: "prose.md", heading: "## Synthesis decision", lacks: "both heading lines, naming them only in prose" },
		],
		({ file, heading, lacks }): BriefRow => ({
			name: `a design sketch that lacks ${lacks} is a tool error naming the first missing heading`,
			call: { name: "m", message: "m", role: "owner", model: "quick", design: `${folder}/${file}` },
			expect: refused(`design sketch ${folder}/${file} holds no \`${heading}\` line: name ${designChoice}`),
		}),
	),
	{
		name: "a leaf call that names a design is a tool error",
		call: { name: "m", message: "m", role: "leaf", model: "quick", design: "yours" },
		expect: refused("a leaf takes no `design`: leave it out"),
	},
	{
		name: "an owner's leaf call that names a design is a tool error that offers no owner to start",
		call: { name: "m", message: "m", role: "leaf", model: "quick", design: "yours" },
		roles: ["leaf"],
		expect: refused("a leaf takes no `design`: leave it out"),
	},
];

test.each(designRows)("$name", (row) => runBriefRow(row));
