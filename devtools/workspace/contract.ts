const skills = "agent/skills";
const framework = `${skills}/dunstify/framework`;
const templates = `${framework}/templates`;
const rust = `${templates}/rust`;

export const manifests = [
	"nx.json",
	"package.json",
	`${skills}/dumpfile/cli/package.json`,
	`${skills}/making-videos/templates/remotion/package.json`,
	`${skills}/statechart/scripts/package.json`,
	`${framework}/nx.json`,
	`${framework}/examples/alchemy/nx.json`,
	`${framework}/examples/alchemy/package.json`,
	`${templates}/fixtures/typescript/sample/package.json`,
	`${templates}/python/package.json`,
	`${templates}/python/pyproject.toml`,
	`${templates}/typescript/package.json`,
	`${rust}/package.json`,
	`${rust}/Cargo.toml`,
	`${rust}/xtask/Cargo.toml`,
	`${rust}/gates/fixtures/Cargo.toml`,
	`${rust}/gates/fixtures/bans/Cargo.toml`,
	`${rust}/gates/fixtures/boundaries/Cargo.toml`,
	`${rust}/gates/fixtures/format/Cargo.toml`,
	`${rust}/gates/fixtures/tests/Cargo.toml`,
	`${rust}/gates/fixtures/types/Cargo.toml`,
];

const roots = "src devtools agent/extensions agent/bin";

export const scripts = {
	gates: "node devtools/workspace/index.ts gates",
	check: "node devtools/workspace/index.ts check",
	"native-gates": "bun run --parallel expiry fmt:check markdown registry sg file-size width knip lint boundaries",
	expiry: "sh devtools/expiry.sh size-limits.txt oxlint.config.ts",
	"fmt:check": "oxfmt --check",
	markdown: "sh devtools/markdown.sh markdown-paths.txt",
	registry: "bun devtools/gates/registry.ts --check",
	sg: `ast-grep scan ${roots}`,
	"file-size": "sh devtools/file-size.sh size-limits.txt",
	width: `sh devtools/width.sh size-limits.txt ${roots}`,
	knip: "knip --no-progress",
	lint: `oxlint ${roots}`,
	boundaries: `depcruise ${roots} --output-type err-long`,
	test: "sh devtools/test.sh",
};

export const project = "pi-harness";

const target = (command: string) => ({
	executor: "nx:run-commands",
	options: { command },
	configurations: {},
	parallelism: true,
});

export const targets = {
	gates: target("bun run native-gates"),
	check: { ...target("bun run test"), dependsOn: ["gates"] },
};
