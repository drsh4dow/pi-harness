import * as Arr from "effect/Array";
import * as Rec from "effect/Record";
import * as Str from "effect/String";

type Env = Readonly<Record<string, string | undefined>>;

export type PublishActor = "standalone" | "primary" | "worker";

const primaryAllowedKeys = new Set(["PI_OWNED_WORK_ROLE", "PI_OWNED_WORK_SOCK", "PI_OWNED_WORK_DRAFT"]);

const marksWorker = (env: Env) =>
	Arr.some(
		Rec.toEntries(env),
		([key, value]) => value !== undefined && Str.startsWith("PI_OWNED_WORK_")(key) && !primaryAllowedKeys.has(key),
	);

export const publishActorOf = (env: Env): PublishActor => {
	if (marksWorker(env)) {
		return "worker";
	}

	const role = env["PI_OWNED_WORK_ROLE"];
	const sock = env["PI_OWNED_WORK_SOCK"];

	if (role === undefined) {
		return sock === undefined ? "standalone" : "worker";
	}

	if (role === "root" && sock !== undefined && Str.isNonEmpty(Str.trim(sock))) {
		return "primary";
	}

	return "worker";
};

export const publishAllowed = (env: Env) => publishActorOf(env) !== "worker";

export const publishRefusal =
	"The harness refused this command. Only the primary publishes externally, so workers and background commands run no external `git push`, `gh pr create`, `gh pr merge`, or publishing `gh stack` commands. Commit locally and name the needed publication in your answer for the primary.";
