import * as Function from "effect/Function";
import * as Str from "effect/String";

export const xmlText = Function.flow(
	Str.replaceAll("&", "&amp;"),
	Str.replaceAll("<", "&lt;"),
	Str.replaceAll(">", "&gt;"),
);

export const attribute = Function.flow(xmlText, Str.replaceAll('"', "&quot;"), Str.replaceAll("\n", "&#10;"));

export const cue = Function.flow(Str.replaceAll(/\s+/gu, " "), Str.trim, xmlText);
