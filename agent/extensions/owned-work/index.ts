import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

import { ownedWork } from "#src/features/owned-work/index.ts";

export default function ownedWorkExtension(pi: ExtensionAPI) {
	ownedWork(process.env)(pi);
}
