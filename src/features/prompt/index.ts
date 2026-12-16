import * as Effect from "effect/Effect";

import { agyPromptOf } from "./agy/index.ts";

export { agyPromptOf, agySkillEnv } from "./agy/index.ts";

export { prompt } from "./extension.ts";

export const agySystemPrompt = (input: Parameters<typeof agyPromptOf>[0]) => agyPromptOf(input).pipe(Effect.as(""));
