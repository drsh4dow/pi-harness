import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

import { usageLedgerFolder } from "#src/client/usage-ledger/index.ts";
import { usageLedger } from "#src/features/usage-ledger/index.ts";

export default function usageLedgerExtension(pi: ExtensionAPI) {
	usageLedger(usageLedgerFolder())(pi);
}
