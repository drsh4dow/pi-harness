import type { PromptCase } from "#tools/cases/run.ts";
import { authoring } from "./authoring.ts";

export const cases: ReadonlyArray<PromptCase> = [...authoring];
