import * as Effect from "effect/Effect";

import type { GuideFile } from "#src/features/loaded/index.ts";
import type { Role } from "#src/features/owned-work/index.ts";
import { entryAt, type Kind } from "./kinds.ts";
import { rolesOf } from "./skills.ts";

const kindOf: Record<Exclude<GuideFile["kind"], "skill">, Kind> = { principle: "principles", playbook: "playbooks" };

const rolesOfGuide = ({ kind, path }: GuideFile) =>
	kind === "skill" ? rolesOf(path) : Effect.map(entryAt(kindOf[kind], path), ({ roles }) => roles);

export const guidesFor = ({ role, guides }: { readonly role: Role; readonly guides: ReadonlyArray<GuideFile> }) =>
	Effect.filter(guides, (guide) =>
		rolesOfGuide(guide).pipe(
			Effect.map((roles) => roles.includes(role)),
			Effect.orElseSucceed(() => false),
		),
	);
