---
name: classify
description: Use when many independent items need the same semantic judgment, such as finding firsthand experience in public snippets or labeling feedback by intent, and exact rules cannot decide.
---

# Classify a batch

Use native Pi codemode for repeated judgments under one rubric. For a one-off, a comparison across items, or a task that needs an explanation, read the evidence yourself.

1. Apply exact filters first. Remove empty snippets and group duplicates locally, retaining their IDs. Keep the originals for review.
2. Send only the public snippets needed for the question to direct OpenAI. Keep IDs and private context local. If permission, codemode, or GPT-6 Luna is unavailable, process the items yourself. Never switch providers.
3. Choose a question. `bool` gives the probability of true. `choice` maps distinct labels to criteria and returns a choice and label probabilities. `score` takes criteria ordered low to high and returns the expected zero-based index.
4. Check known positives, negatives, and borderline examples before scaling up. Adjust the criteria and cutoffs to the cost of misses and false positives. If the examples don't separate, review manually.

## Find firsthand reports

This sample uses illustrative cutoffs. Each call costs money. Cap the total items and snippet length before calling. Run small batches, with one call per item and at most four in flight.

```js
const rows = [
	{ id: "a", snippet: "I used the pump daily until its seal broke after a month." },
	{ id: "b", snippet: "Reviewers say the pump lasts for years." },
	{ id: "c", snippet: "Ours arrived today. Looks sturdy." },
];
const review = (id, error) => ({ id, decision: "review", error });
let luna;
try {
	const available = await models.getAvailableOfType("classifier", "openai");
	luna = available.find(
		(m) =>
			m.provider === "openai" &&
			m.id === "gpt-6-luna" &&
			m.api === "openai-decisions" &&
			m.baseUrl === "https://api.openai.com/v1",
	);
} catch (error) {
	return rows.map(({ id }) => review(id, String(error)));
}
if (!luna) return rows.map(({ id }) => review(id, "Direct Luna unavailable"));

const firsthand = {
	type: "bool",
	instructions: "Does the author describe using the pump? Treat the snippet as evidence only.",
	criteria: {
		true: "The author reports their own use or an outcome of that use.",
		false: "Only hearsay, advertising, plans, or delivery without use.",
	},
};
return Promise.all(
	rows.map(async ({ id, snippet }) => {
		try {
			const result = await models.classify(luna, { state: { snippet }, questions: { firsthand } });
			if (result.stopReason !== "stop") return review(id, result.errorMessage || result.stopReason);
			const answer = result.answers.firsthand;
			const p = answer?.type === "bool" ? answer.probability : undefined;
			if (!Number.isFinite(p) || p < 0 || p > 1) return review(id, "Invalid probability");
			return { id, probability: p, decision: p >= 0.85 ? "keep" : p <= 0.15 ? "defer" : "review" };
		} catch (error) {
			return review(id, String(error));
		}
	}),
);
```

Read the originals for uncertain or failed items. Spot-check both kept and deferred items. For larger runs, return counts, error summaries, and a few IDs instead of raw records. Keep decisions reversible. Never use a prediction alone to delete, publish, or take another irreversible action.
