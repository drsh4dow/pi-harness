type Env = Readonly<Record<string, string | undefined>>;

export const publishAllowed = (env: Env) =>
	env["PI_OWNED_WORK_ROLE"] !== "leaf" || env["PI_OWNED_WORK_PUBLISH"] === "1";

export const publishRefusal =
	"The harness refused this command. Your brief does not allow publishing, so you run no `git push`, `gh pr create` or `gh pr merge`. Name the needed action in your answer instead, and your parent takes it.";
