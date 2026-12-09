import type { Api, AssistantMessage, Model } from "@earendil-works/pi-ai";
import { createModels, type Provider } from "@earendil-works/pi-ai/models";
import type { AgentEndEvent, ExtensionHandler, RegisteredCommand } from "@earendil-works/pi-coding-agent";
import * as DateTime from "effect/DateTime";

import { accountProviders, accounts, claudeAccounts, isRateLimited } from "#src/features/claude-accounts/index.ts";

const realFetch = globalThis.fetch;
const requests: Array<{ readonly url: string; readonly headers: Headers }> = [];
let reply = () => Response.json({ error: { message: "stop here" } }, { status: 400 });

globalThis.fetch = Object.assign(
	(...[url, init]: Parameters<typeof fetch>) => {
		requests.push({
			url: typeof url === "string" || url instanceof URL ? url.toString() : url.url,
			headers: new Headers(init?.headers),
		});

		return Promise.resolve(reply());
	},
	{ preconnect: realFetch.preconnect },
);

const print = (line: object) => {
	console.log(JSON.stringify(line));
};

type Store = NonNullable<NonNullable<Parameters<typeof createModels>[0]>["credentials"]>;

type Credential = NonNullable<Awaited<ReturnType<Store["read"]>>>;

const memoryStore = (initial: Readonly<Record<string, Credential>>): Store => {
	const stored = new Map(Object.entries(initial));

	return {
		read: (id) => Promise.resolve(stored.get(id)),
		list: () => Promise.resolve([...stored].map(([providerId, { type }]) => ({ providerId, type }))),
		modify: async (id, change) => {
			const next = await change(stored.get(id));

			if (next !== undefined) {
				stored.set(id, next);
			}

			return stored.get(id);
		},
		delete: (id) => {
			stored.delete(id);

			return Promise.resolve();
		},
	};
};

const anthropicEnv = new Map([
	["ANTHROPIC_API_KEY", "sk-ant-api03-from-env"],
	["ANTHROPIC_OAUTH_TOKEN", "sk-ant-oat01-from-env"],
	["ANTHROPIC_AUTH_TOKEN", "bearer-from-env"],
]);

const backs: Array<{ readonly account: string; readonly back: string }> = [];

const modelsWith = (credentials: Readonly<Record<string, Credential>>) => {
	const models = createModels({
		credentials: memoryStore(credentials),
		authContext: { env: (name) => Promise.resolve(anthropicEnv.get(name)), fileExists: () => Promise.resolve(false) },
	});

	for (const provider of accountProviders((account, back) => {
		backs.push({ account, back: DateTime.formatIso(back) });
	})) {
		models.setProvider(provider);
	}

	return models;
};

const keyOf = async (models: ReturnType<typeof modelsWith>, provider: string) =>
	(await models.getAuth(provider))?.auth.apiKey ?? null;

for (const provider of accountProviders(() => undefined)) {
	const models = createModels({ credentials: memoryStore({}) });

	models.setProvider(provider);

	const offered = models.getModels(provider.id);

	print({
		step: "provider",
		id: provider.id,
		name: provider.name,
		oauth: provider.auth.oauth?.name ?? null,
		apiKey: provider.auth.apiKey?.name ?? null,
		models: offered.map(({ id }) => id),
		supportsMessageThreads: [
			...new Set(
				offered.map((model) =>
					model.compat !== undefined && "supportsMessageThreads" in model.compat
						? model.compat.supportsMessageThreads
						: null,
				),
			),
		],
	});
}

const pasting = (text: string) => ({ prompt: () => Promise.resolve(text), notify: () => undefined });

const loggedIn = modelsWith({});

await loggedIn.login("ultra-b", "api_key", pasting("  sk-ant-oat01-ultra-b\n"));
print({ step: "setup-token login", apiKey: await keyOf(loggedIn, "ultra-b") });

const refusing = modelsWith({});
const refused = await refusing.login("ultra-b", "api_key", pasting("sk-ant-api03-key")).then(
	() => ({ failed: false, message: null }),
	(error: unknown) => ({ failed: true, message: error instanceof Error ? error.message : String(error) }),
);

print({ step: "api key login", ...refused, apiKey: await keyOf(refusing, "ultra-b") });

const fromEnv = modelsWith({});

for (const { id } of accounts) {
	print({ step: "env only", id, apiKey: await keyOf(fromEnv, id) });
}

const ultraB = { "ultra-b": { type: "api_key", key: "sk-ant-oat01-ultra-b" } } satisfies Readonly<
	Record<string, Credential>
>;

const send = async () => {
	const before = requests.length;
	const models = modelsWith(ultraB);
	const model = models.getModel("ultra-b", "claude-opus-5-5");

	if (model === undefined) {
		throw new Error("ultra-b has no claude-opus-5-5");
	}

	const message = await models.completeSimple(model, { messages: [{ role: "user", content: "hi", timestamp: 0 }] });

	return { message, sent: requests.slice(before) };
};

const onBadRequest = await send();

print({
	step: "request",
	requests: onBadRequest.sent.map(({ url, headers }) => ({
		url,
		authorization: headers.get("authorization"),
		anthropicBeta: headers.get("anthropic-beta"),
	})),
	stopReason: onBadRequest.message.stopReason,
	isRateLimited: isRateLimited(onBadRequest.message),
});

reply = () =>
	Response.json(
		{ type: "error", error: { type: "rate_limit_error", message: "limit" } },
		{
			status: 429,
			headers: {
				"anthropic-ratelimit-unified-status": "rejected",
				"anthropic-ratelimit-unified-7d-status": "rejected",
				"anthropic-ratelimit-unified-7d-reset": "1794438000",
			},
		},
	);
backs.length = 0;

const onRateLimit = await send();

print({
	step: "429",
	requests: onRateLimit.sent.length,
	limited: backs,
	stopReason: onRateLimit.message.stopReason,
	errorMessage: onRateLimit.message.errorMessage ?? null,
	isRateLimited: isRateLimited(onRateLimit.message),
});

type Command = Omit<RegisteredCommand, "name" | "sourceInfo">;

const providers: Array<string> = [];
const commands = new Map<string, Command>();
let agentEnd: ExtensionHandler<AgentEndEvent> | undefined;
let switching = true;

const pi = {
	registerProvider: (provider: Provider) => {
		providers.push(provider.id);
	},
	registerCommand: (name: string, command: Command) => {
		print({ step: "registerCommand", name, description: command.description ?? null });
		commands.set(name, command);
	},
	on: (event: string, handler: ExtensionHandler<AgentEndEvent>) => {
		print({ step: "on", event });
		agentEnd = handler;
	},
	getThinkingLevel: () => "high",
	setThinkingLevel: (level: string) => {
		print({ step: "setThinkingLevel", level });
	},
	setModel: (model: Model<Api>) => {
		print({ step: "setModel", provider: model.provider, id: model.id, switched: switching });

		return Promise.resolve(switching);
	},
};

claudeAccounts(pi as never);
print({ step: "registerProvider", providers });

const registry = modelsWith({});
const opusOn = (provider: string) => registry.getModel(provider, "claude-opus-5-5");

const sessionWith = (current: Model<Api> | undefined, picked: string | undefined) => ({
	model: current,
	signal: undefined,
	ui: {
		notify: (text: string, level: string) => {
			print({ step: "notify", text, level });
		},
		select: (title: string, options: ReadonlyArray<string>) => {
			print({ step: "select", title, options });

			return Promise.resolve(picked);
		},
		setStatus: (key: string, text: string | undefined) => {
			print({ step: "setStatus", key, text: text ?? null });
		},
	},
	modelRegistry: {
		find: (provider: string, id: string) => registry.getModel(provider, id),
		hasConfiguredAuth: () => true,
	},
});

const account = commands.get("account");

const runAccount = async (typed: string, current: Model<Api> | undefined, picked?: string) => {
	print({ step: "/account", typed, current: current === undefined ? null : `${current.provider}/${current.id}` });
	await account?.handler(typed, sessionWith(current, picked) as never);
};

await runAccount(" ent ", opusOn("ultra-a"));
await runAccount("", opusOn("ultra-a"), "ent");
await runAccount("", opusOn("ultra-a"));
await runAccount("ultra-c", opusOn("ultra-a"));
await runAccount("ent", undefined);
switching = false;
await runAccount("ultra-b", opusOn("ultra-a"));
switching = true;

print({ step: "completions", prefix: "ul", items: (await account?.getArgumentCompletions?.("ul")) ?? null });

const failed = (errorMessage: string): AssistantMessage => ({
	role: "assistant",
	content: [],
	api: "anthropic-messages",
	provider: "ultra-a",
	model: "claude-opus-5-5",
	usage: {
		input: 0,
		output: 0,
		cacheRead: 0,
		cacheWrite: 0,
		totalTokens: 0,
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
	},
	stopReason: "error",
	errorMessage,
	timestamp: 0,
});

const endWith = async (message: AssistantMessage) => {
	print({ step: "agent_end", stopReason: message.stopReason, errorMessage: message.errorMessage ?? null });
	await agentEnd?.(
		{ type: "agent_end", messages: [{ role: "user", content: "hi", timestamp: 0 }, message] },
		sessionWith(opusOn("ultra-a"), undefined) as never,
	);
};

await endWith(failed("500 overloaded"));
await endWith(failed('429 {"type":"error","error":{"type":"rate_limit_error","message":"limit"}}'));

print({ step: "fetch calls", total: requests.length });
