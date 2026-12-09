import type { ToolResultMessage } from "@earendil-works/pi-ai";

export const readResult = (text: string): ToolResultMessage => ({
	role: "toolResult",
	toolCallId: "call",
	toolName: "read",
	content: [{ type: "text", text }],
	isError: false,
	timestamp: 0,
});
