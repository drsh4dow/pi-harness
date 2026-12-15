import type { UUID } from "node:crypto";
import { randomUUID } from "node:crypto";

const id: UUID = randomUUID();

export { id };
