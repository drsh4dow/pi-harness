import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

import { web } from "#src/features/web/index.ts";

export default function webExtension(pi: ExtensionAPI) {
	web(process.env)(pi);
}
