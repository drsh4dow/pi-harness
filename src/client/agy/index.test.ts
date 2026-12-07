import { expect, test } from "bun:test";

import { isHarnessSession } from "./index.ts";

test.each([
	{ name: "1 marks a harness session", env: { PI_HARNESS_AGY: "1" }, harness: true },
	{ name: "no marker is a plain agy session", env: {}, harness: false },
	{ name: "any other value is a plain agy session", env: { PI_HARNESS_AGY: "true" }, harness: false },
])("PI_HARNESS_AGY: $name", ({ env, harness }) => {
	expect(isHarnessSession(env)).toBe(harness);
});
