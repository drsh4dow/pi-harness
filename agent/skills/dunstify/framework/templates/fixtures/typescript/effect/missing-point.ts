import { Schema } from "effect";

class MissingPoint extends Schema.TaggedError<MissingPoint>()("MissingPoint", {
	row: Schema.Number,
}) {}

export { MissingPoint };
