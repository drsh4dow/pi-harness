import { expect, test } from "bun:test";

import * as Option from "effect/Option";

import { cacheHomeOf, resolvePath, variable } from "./env.ts";

test("variable reads a set variable", () => {
	expect(variable({ HOME: "/home/u" })("HOME")).toEqual(Option.some("/home/u"));
});

test("an empty variable counts as unset", () => {
	expect(variable({ HOME: "" })("HOME")).toEqual(Option.none());
	expect(variable({ HOME: undefined })("HOME")).toEqual(Option.none());
	expect(variable({})("HOME")).toEqual(Option.none());
});

test.each([
	{ name: "XDG_CACHE_HOME wins over HOME", env: { XDG_CACHE_HOME: "/c", HOME: "/home/u" }, got: Option.some("/c") },
	{
		name: "an empty XDG_CACHE_HOME falls back to HOME/.cache",
		env: { XDG_CACHE_HOME: "", HOME: "/home/u" },
		got: Option.some("/home/u/.cache"),
	},
	{ name: "HOME alone gives HOME/.cache", env: { HOME: "/home/u" }, got: Option.some("/home/u/.cache") },
	{ name: "neither gives none", env: {}, got: Option.none() },
])("the cache home: $name", ({ env, got }) => {
	expect(cacheHomeOf(env)).toEqual(got);
});

test.each([
	{ base: "/a/b/sub", target: "../agent", got: "/a/b/agent" },
	{ base: "/a/b", target: "./agent/", got: "/a/b/agent" },
	{ base: "/a/b", target: "agent//bin/..", got: "/a/b/agent" },
	{ base: "/a/b", target: "/abs/agent/", got: "/abs/agent" },
	{ base: "/a", target: "../../..", got: "/" },
	{ base: "/a/b/", target: ".", got: "/a/b" },
])("$target against $base resolves to $got", ({ base, target, got }) => {
	expect(resolvePath(base)(target)).toBe(got);
});
