import { expect, test } from "bun:test";

import { isPinnedMerge, pr42, url42 } from "./merge-confirmation.fixture.ts";

test("a merge counts as pinned only when gh receives each of its flags as its own argument", () => {
	const separate = ["pr", "merge", url42, "--rebase", "--match-head-commit", pr42.head];
	const fused = ["pr", "merge", url42, `--rebase --match-head-commit ${pr42.head}`];

	expect([isPinnedMerge({ argv: separate }), isPinnedMerge({ argv: fused })]).toEqual([true, false]);
});
