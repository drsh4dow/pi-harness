import type { AssistantMessage } from "@earendil-works/pi-ai";
import { getBuiltinModel } from "@earendil-works/pi-ai/providers/all";
import type { ContextUsage, SessionEntry } from "@earendil-works/pi-coding-agent";

import { footer } from "#src/features/footer/index.ts";

type Handler = (event: unknown, ctx: unknown) => unknown;

interface Component {
	readonly render: (width: number) => ReadonlyArray<string>;
	readonly dispose?: () => void;
}

type Factory = (tui: unknown, theme: unknown, data: unknown) => Component;

const opus = getBuiltinModel("anthropic", "claude-opus-5-5");

const home = Bun.env.HOME ?? "/missing-home";

const start = Date.parse("2026-01-01T09:00:00Z");

const sgr: Readonly<Record<string, number>> = { dim: 2, warning: 33, error: 31 };

const theme = {
	fg: (color: string, text: string) => `\u001B[${String(sgr[color] ?? 35)}m${text}\u001B[39m`,
	bold: (text: string) => `\u001B[1m${text}\u001B[22m`,
};

interface Reply {
	readonly at: number;
	readonly input: number;
	readonly cacheRead: number;
	readonly cacheWrite: number;
	readonly cost: number;
}

const replyEntry = (index: number, { at, input, cacheRead, cacheWrite, cost }: Reply): SessionEntry => {
	const message: AssistantMessage = {
		role: "assistant",
		content: [{ type: "text", text: "Done." }],
		api: "anthropic-messages",
		provider: "anthropic",
		model: "claude-opus-5-5",
		usage: {
			input,
			output: 40,
			cacheRead,
			cacheWrite,
			totalTokens: input + 40 + cacheRead + cacheWrite,
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: cost },
		},
		stopReason: "stop",
		timestamp: at,
	};

	return {
		type: "message",
		id: `e${String(index)}`,
		parentId: index === 0 ? null : `e${String(index - 1)}`,
		timestamp: new Date(at).toISOString(),
		message,
	};
};

interface Scene {
	readonly mode?: string;
	readonly cwd: string;
	readonly name?: string;
	readonly branch?: string | null;
	readonly replies: ReadonlyArray<Reply>;
	readonly subscription?: boolean;
	readonly context?: ContextUsage;
	readonly providers?: number;
	readonly statuses?: ReadonlyArray<readonly [string, string]>;
	readonly noModel?: boolean;
	readonly thinking?: string;
	readonly widths: ReadonlyArray<number>;
	readonly moveBranch?: Reply;
}

const play = async (scene: Scene) => {
	const handlers = new Map<string, Handler>();
	const entries = scene.replies.map((reply, index) => replyEntry(index, reply));
	const factories: Array<Factory> = [];
	let renders = 0;
	let onBranch = (): void => undefined;
	let disposed = 0;

	footer({
		on: ((event: string, handler: Handler) => {
			handlers.set(event, handler);
		}) as never,
		getThinkingLevel: () => (scene.thinking ?? "high") as never,
	});

	const ctx = {
		mode: scene.mode ?? "tui",
		cwd: scene.cwd,
		isProjectTrusted: () => true,
		sessionManager: {
			getCwd: () => scene.cwd,
			getEntries: () => entries,
			getLeafId: () => entries.at(-1)?.id ?? null,
			getSessionId: () => "session-1",
			getSessionName: () => scene.name,
		},
		model: scene.noModel === true ? undefined : opus,
		modelRegistry: { isUsingOAuth: () => scene.subscription ?? false },
		getContextUsage: () => scene.context,
		ui: {
			setFooter: (factory: Factory) => {
				factories.push(factory);
			},
		},
	};

	console.log(`handler returned ${String(await handlers.get("session_start")?.({ type: "session_start" }, ctx))}`);
	console.log(`setFooter calls ${String(factories.length)}`);

	const [factory] = factories;

	if (factory === undefined) {
		return;
	}

	const component = factory(
		{
			requestRender: () => {
				renders += 1;
			},
		},
		theme,
		{
			getGitBranch: () => (scene.branch === undefined ? "main" : scene.branch),
			getExtensionStatuses: () => new Map(scene.statuses ?? []),
			getAvailableProviderCount: () => scene.providers ?? 1,
			onBranchChange: (callback: () => void) => {
				onBranch = callback;

				return () => {
					disposed += 1;
				};
			},
		},
	);

	const show = () => {
		for (const width of scene.widths) {
			console.log(`width ${String(width)}`);

			for (const line of component.render(width)) {
				console.log(JSON.stringify(line));
			}
		}
	};

	show();

	if (scene.moveBranch !== undefined) {
		entries.push(replyEntry(entries.length, scene.moveBranch));
		onBranch();
		onBranch();
		console.log(`requestRender calls ${String(renders)}`);
		show();
	}

	component.dispose?.();
	console.log(`dispose calls ${String(disposed)}`);
};

const cached = { at: start, input: 100, cacheRead: 0, cacheWrite: 900, cost: 0.5 };
const hit = { at: start + 754_000, input: 50, cacheRead: 950, cacheWrite: 0, cost: 0.25 };

const scenes: ReadonlyArray<readonly [string, Scene]> = [
	[
		"under home with cache and cost",
		{
			cwd: `${home}/code/app`,
			name: "fix the footer",
			replies: [cached, hit],
			context: { tokens: 291_000, contextWindow: 1_000_000, percent: 29.1 },
			widths: [100, 60, 28],
		},
	],
	[
		"home itself on a subscription near the limit with several providers",
		{
			cwd: home,
			subscription: true,
			providers: 2,
			replies: [cached, { ...hit, at: start + 3_725_000 }],
			context: { tokens: 755_000, contextWindow: 1_000_000, percent: 75.5 },
			widths: [100, 50],
		},
	],
	[
		"outside home past the limit with statuses and no branch",
		{
			cwd: "/work",
			branch: null,
			replies: [{ at: start, input: 10, cacheRead: 0, cacheWrite: 0, cost: 0 }],
			context: { tokens: 950_000, contextWindow: 1_000_000, percent: 95 },
			statuses: [
				["b", "two\nlines "],
				["a", "\ttab\r\nand   spaces"],
			],
			thinking: "off",
			widths: [80, 20],
		},
	],
	["no model and no context", { cwd: `${home}/x`, noModel: true, providers: 3, replies: [], widths: [60] }],
	[
		"a branch change asks for a render and a moved leaf refreshes the stats",
		{
			cwd: `${home}/code/app`,
			replies: [cached],
			context: { tokens: 10_000, contextWindow: 1_000_000, percent: 1 },
			moveBranch: hit,
			widths: [70],
		},
	],
	["print mode", { mode: "print", cwd: `${home}/code/app`, replies: [cached], widths: [60] }],
];

const wanted = process.argv.slice(2);

for (const [name, scene] of scenes) {
	if (wanted.length === 0 || wanted.includes(name)) {
		console.log(`# ${name}`);
		await play(scene);
	}
}
