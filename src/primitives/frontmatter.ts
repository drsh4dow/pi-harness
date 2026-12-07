import * as Option from "effect/Option";
import * as Str from "effect/String";

export interface Frontmatter {
	readonly frontmatter: unknown;
	readonly body: string;
}

const newlines = (text: string) => Str.replaceAll("\r", "\n")(Str.replaceAll("\r\n", "\n")(text));

const withoutBom = (text: string) => (Str.startsWith("\uFEFF")(text) ? Str.slice(1)(text) : text);

const closingLine = (text: string) =>
	Str.startsWith("---")(text) ? Option.map(Str.indexOf("\n---")(Str.slice(3)(text)), (at) => at + 3) : Option.none();

export const parseFrontmatter = (text: string): Frontmatter => {
	const normalized = newlines(withoutBom(text));

	return Option.match(closingLine(normalized), {
		onNone: () => ({ frontmatter: {}, body: normalized }),
		onSome: (end) => ({
			frontmatter: Bun.YAML.parse(Str.slice(4, end)(normalized)) ?? {},
			body: Str.trim(Str.slice(end + 4)(normalized)),
		}),
	});
};
