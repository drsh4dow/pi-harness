import { expect, test } from "bun:test";

import * as Option from "effect/Option";

import { variable } from "./env.ts";

test("variable reads a set variable", () => {
	expect(variable({ HOME: "/home/u" })("HOME")).toEqual(Option.some("/home/u"));
});

test("an empty variable counts as unset", () => {
	expect(variable({ HOME: "" })("HOME")).toEqual(Option.none());
	expect(variable({ HOME: undefined })("HOME")).toEqual(Option.none());
	expect(variable({})("HOME")).toEqual(Option.none());
});
