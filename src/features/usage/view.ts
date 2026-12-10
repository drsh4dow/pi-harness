import type { Theme } from "@earendil-works/pi-coding-agent";
import { Box, type Component, type TUI, Text } from "@earendil-works/pi-tui";
import * as Arr from "effect/Array";
import * as Function from "effect/Function";
import * as Option from "effect/Option";

import { type Block, type Card, blockLines } from "./card.ts";

type Paint = Pick<Theme, "fg" | "bold" | "bg">;

const spinner = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"] as const;

const framed = (theme: Paint, lines: ReadonlyArray<string>) => {
	const box = new Box(1, 1, (text) => theme.bg("customMessageBg", text));
	const text = new Text(Arr.join(lines, "\n"), 0, 0);

	box.addChild(text);

	return { box, text };
};

const titled = (theme: Paint, title: string, blocks: ReadonlyArray<Block>) => [
	title,
	"",
	...blockLines({ blocks, theme }),
];

export const cardComponent = ({ card, theme }: { readonly card: Card; readonly theme: Paint }): Component => {
	const title = `${theme.bold("Usage")}  ${theme.fg("dim", card.readAt)}`;

	return framed(theme, titled(theme, title, card.blocks)).box;
};

interface LiveCard {
	readonly update: (index: number, block: Block) => void;
	readonly omit: (index: number) => void;
	readonly tick: () => void;
	readonly component: (tui: Pick<TUI, "requestRender">, theme: Paint) => Component;
}

export const liveCard = (initial: ReadonlyArray<Block>): LiveCard => {
	const blocks = Arr.map(initial, Option.some);
	let frame = 0;
	let redraw: () => void = Function.constVoid;

	const lines = (theme: Paint) => {
		const shown = Arr.getSomes(blocks);
		const read = Arr.filter(shown, ({ body }) => body.kind !== "reading").length;
		const glyph = theme.fg("accent", spinner[frame % spinner.length] ?? "");
		const title = `${glyph} ${theme.bold("Usage")}  ${theme.fg("dim", `${read} of ${shown.length} accounts read`)}`;

		return titled(theme, title, shown);
	};

	return {
		update: (index, block) => {
			blocks[index] = Option.some(block);
			redraw();
		},
		omit: (index) => {
			blocks[index] = Option.none();
			redraw();
		},
		tick: () => {
			frame += 1;
			redraw();
		},
		component: (tui, theme) => {
			const { box, text } = framed(theme, lines(theme));

			redraw = () => {
				text.setText(Arr.join(lines(theme), "\n"));
				tui.requestRender();
			};

			return box;
		},
	};
};
