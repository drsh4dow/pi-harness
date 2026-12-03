import { afterAll, expect, test } from "bun:test";

import * as Effect from "effect/Effect";

const testScript = `${import.meta.dirname}/../test.sh`;
const scratch = `${Bun.env["TMPDIR"] ?? "/tmp"}/test-paths-test-${process.pid}`;

afterAll(() => Effect.runPromise(Effect.promise(() => Bun.$`rm -rf ${scratch}`)));

test("bun run test with no paths runs the tests under .pi/skills, a folder bun's discovery skips", () =>
	Effect.runPromise(
		Effect.gen(function* () {
			yield* Effect.promise(() =>
				Bun.write(
					`${scratch}/.pi/skills/probe/probe.test.ts`,
					`import { test } from "bun:test";\ntest("probe", () => {});\n`,
				),
			);

			const done = yield* Effect.promise(() => Bun.$`sh ${testScript}`.cwd(scratch).nothrow().quiet());

			expect(done.exitCode).toBe(0);
			expect(done.stderr.toString()).toContain("1 pass");
		}),
	));
