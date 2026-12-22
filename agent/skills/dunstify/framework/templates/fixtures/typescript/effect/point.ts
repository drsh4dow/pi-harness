import { Schema } from "effect";

const Point = Schema.Struct({ column: Schema.Number, row: Schema.Number });
const Path = Schema.Array(Point);

export { Path, Point };
