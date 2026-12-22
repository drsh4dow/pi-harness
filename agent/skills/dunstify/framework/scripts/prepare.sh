#!/bin/sh
set -eu
case "$#:${1-}" in
	0:|1:--check|1:--offline) ;;
	*) echo "usage: sh $0 [--offline|--check]" >&2; exit 2 ;;
esac
cd "$(dirname "$0")/.."
export MISE_AUTO_INSTALL=false MISE_OFFLINE=true RUSTUP_AUTO_INSTALL=0
export TURBO_TELEMETRY_DISABLED=1 UV_PYTHON_DOWNLOADS=never

want=1.5.0
select_bun() {
	case "$1" in /*/shims/*|/*/fallback-bin/*|[!/]*) return 1 ;; esac
	[ -x "$1" ] && [ "$("$1" --version 2>/dev/null)" = "$want" ] || return 1
	bun=$1
}
bun=
old_ifs=$IFS
IFS=:
set -f
for dir in $PATH; do
	if select_bun "$dir/bun"; then break; fi
done
IFS=$old_ifs
if [ -z "$bun" ]; then
	home=$(mise where "bun@$want" 2>/dev/null || :)
	if [ -z "$home" ] || ! select_bun "$home/bin/bun"; then
		echo "prepare: missing bun@$want; install it or correct PATH" >&2
		exit 1
	fi
fi

exec "$bun" --no-install --no-env-file - "${1-}" "$0" <<'BUN'
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { dirname, resolve } from "node:path";

const [, , mode, script] = Bun.argv;
const check = mode === "--check";
const offline = mode !== "";
const fail = message => {
	console.error(`prepare: ${message}`);
	process.exit(1);
};
const missing = what => fail(`${what} missing or changed; run sh ${script}`);
const read = path => readFileSync(path, "utf8");
const root = process.cwd();
const python = existsSync("pyproject.toml");
const rust = existsSync("rust-toolchain.toml");
for (const path of [".dunst", "node_modules", ...(python ? [".venv"] : []), ...(rust ? ["target"] : [])]) {
	if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) fail(`${path} must be worktree-local, not a symlink`);
}
const pkg = JSON.parse(read("package.json"));
const deps = { ...pkg.dependencies, ...pkg.devDependencies };
const exact = /^\d+\.\d+\.\d+$/;
if (pkg.packageManager !== `bun@${Bun.version}` || !exact.test(pkg.engines?.node) || !exact.test(deps.turbo)) {
	fail(`package.json must pin bun@${Bun.version}, engines.node and turbo`);
}
const pins = { node: pkg.engines.node };
if (python) Object.assign(pins, { uv: "0.13.12", python: "3.14.10" });
if (rust) {
	if (Bun.TOML.parse(read("rust-toolchain.toml")).toolchain.channel !== "1.99.1") fail("expected rust-toolchain.toml channel 1.99.1");
	Object.assign(pins, { rustc: "1.99.1", cargo: "1.99.1", "cargo-deny": "0.20.2", "cargo-machete": "0.9.2", just: "1.59.0" });
	process.env.RUSTUP_TOOLCHAIN = pins.rustc;
}
const run = (...args) => spawnSync(args[0], args.slice(1), { encoding: "utf8" });
const version = path => {
	const result = run(path, "--version");
	return result.status === 0 ? result.stdout.trim().match(/^(?:[\w-]+ )?v?(\d+\.\d+\.\d+)(?:\s|$)/)?.[1] : undefined;
};
const search = process.env.PATH.split(":").filter(dir => dir.startsWith("/") && !/\/(shims|fallback-bin|\.venv\/bin)\/?$/.test(dir));
function* candidates(name, pin) {
	if (name === "rustc" || name === "cargo") {
		const result = run("rustup", "which", "--toolchain", pin, name);
		if (result.status === 0) yield result.stdout.trim();
	}
	for (const dir of search) yield `${dir}/${name}`;
	const mise = run("mise", "where", `${name}@${pin}`);
	if (mise.status === 0) {
		for (const sub of ["bin", ".mise-bins", ""]) yield resolve(mise.stdout.trim(), sub, name);
	}
	if (name === "python") {
		const found = run("uv", "python", "find", "--offline", "--system", pin);
		if (found.status === 0) yield found.stdout.trim();
	}
}
const dirs = new Set([dirname(process.execPath)]);
const which = name => Bun.which(name, { PATH: process.env.PATH });
for (const [name, pin] of Object.entries(pins)) {
	let selected;
	for (const path of candidates(name, pin)) {
		if (existsSync(path) && version(path) === pin) {
			selected = path;
			break;
		}
	}
	if (!selected) fail(`missing ${name}@${pin}; install it or correct PATH`);
	if (selected !== which(name)) console.error(`prepare: selecting ${selected} for ${name}@${pin} instead of PATH`);
	dirs.add(realpathSync(dirname(selected)));
	process.env.PATH = [...dirs, ...search].join(":");
}
for (const [name, pin] of Object.entries(pins)) {
	if (version(name) !== pin) fail(`PATH shadows ${name}@${pin}; correct PATH`);
}
const env = {
	MISE_AUTO_INSTALL: "false", RUSTUP_AUTO_INSTALL: "0", TURBO_TELEMETRY_DISABLED: "1",
	UV_PYTHON_DOWNLOADS: "never", UV_OFFLINE: "1", UV_NO_SYNC: "1", CARGO_NET_OFFLINE: "true",
};
if (python) Object.assign(env, { UV_PROJECT_ENVIRONMENT: resolve(".venv"), UV_PYTHON: which("python") });
if (rust) Object.assign(env, { RUSTUP_TOOLCHAIN: pins.rustc, CARGO_TARGET_DIR: resolve("target") });
Object.assign(process.env, env);
delete process.env.UV_NO_SYNC;
const platform = `${process.platform}-${process.arch === "x64" ? "64" : process.arch}`;
const binary = () => resolve(realpathSync("node_modules/turbo"), `../@turbo/${platform}/bin/turbo`);
const host = [hostname(), platform, root, Bun.version];
const fingerprint = (...files) => {
	const hash = createHash("sha256").update(JSON.stringify(host));
	for (const file of files) hash.update(JSON.stringify([file, existsSync(file) ? read(file) : null]));
	return hash.digest("hex");
};
const bunKey = () => createHash("sha256")
	.update(JSON.stringify([pkg.packageManager, pkg.engines.node, deps, pkg.optionalDependencies, pkg.overrides, pkg.patchedDependencies]))
	.update(JSON.stringify(existsSync("bunfig.toml") ? Bun.TOML.parse(read("bunfig.toml")).install ?? {} : {}))
	.update(fingerprint("bun.lock", ...Object.values(pkg.patchedDependencies ?? {})))
	.digest("hex");
const record = ".dunst/env.sh";
const previous = existsSync(record) ? read(record) : "";
function installed() {
	if (!existsSync("bun.lock")) return false;
	const modules = resolve("node_modules");
	const seen = new Map();
	function present(name, pin, paths) {
		const index = paths.findIndex(dir => existsSync(`${dir}/${name}/package.json`));
		if (index < 0) return false;
		const path = `${paths[index]}/${name}/package.json`;
		if (seen.has(path)) return Bun.semver.satisfies(seen.get(path), pin);
		let manifest;
		try { manifest = JSON.parse(read(path)); } catch { return false; }
		if (typeof manifest.version !== "string" || !Bun.semver.satisfies(manifest.version, pin)) return false;
		if (path === `${modules}/${name}/package.json` && Object.hasOwn(deps, name)) {
			const bins = typeof manifest.bin === "string" ? [name.split("/").at(-1)] : Object.keys(manifest.bin ?? {});
			if (bins.some(bin => !existsSync(`node_modules/.bin/${bin}`))) return false;
		}
		seen.set(path, manifest.version);
		const packageDir = realpathSync(dirname(path));
		const local = [resolve(packageDir,"node_modules"), resolve(packageDir, name.startsWith("@") ? "../.." : ".."), ...paths.slice(index)];
		return Object.entries(manifest.dependencies ?? {}).every(([child, range]) =>
			Object.hasOwn(manifest.optionalDependencies ?? {}, child) || present(child, range, local));
	}
	if (!Object.entries(deps).every(([name, pin]) => present(name, pin, [modules]))) return false;
	const turbo = binary();
	if (version(turbo) !== deps.turbo) return false;
	process.env.TURBO_BINARY_PATH = turbo;
	if (version("node_modules/.bin/turbo") !== deps.turbo) return false;
	return !deps["@ast-grep/cli"] || version("node_modules/.bin/ast-grep") === deps["@ast-grep/cli"];
}
function install(...args) {
	console.error(`prepare: ${args.join(" ")}`);
	const result = spawnSync(args[0], args.slice(1), { stdio: "inherit" });
	if (result.status !== 0) fail(`${args[0]} failed${offline ? "; populate the shared cache with an online prepare" : ""}`);
}
const intact = installed();
if (!intact || (previous && !previous.startsWith(`# bun ${bunKey()}\n`))) {
	if (check) missing("Bun dependencies");
	const args = ["bun", "install", "--backend=copyfile", "--ignore-scripts"];
	if (offline) args.push("--offline");
	if (existsSync("bun.lock")) args.push("--frozen-lockfile");
	if (!intact && existsSync("node_modules")) args.push("--force");
	install(...args);
	if (!installed()) fail("Bun dependency versions or executables do not match package.json");
}
const inputs = [];
if (python) {
	inputs.push("pyproject.toml", "uv.lock");
	const dev = Bun.TOML.parse(read("pyproject.toml"))["dependency-groups"]?.dev ?? [];
	const commands = { "ast-grep-cli": "ast-grep", "import-linter": "lint-imports", basedpyright: "basedpyright", pytest: "pytest", ruff: "ruff", vulture: "vulture" };
	const absent = () => Object.keys(commands).filter(name => dev.some(dep => typeof dep === "string" && dep.startsWith(`${name}==`)) && !existsSync(`.venv/bin/${commands[name]}`));
	const synced = () => {
		if (!existsSync("uv.lock") || absent().length || version(".venv/bin/python") !== pins.python) return false;
		const check = ["uv", "sync", "--offline", "--locked", "--check"];
		if (run(...check).status === 0) return true;
		if (!previous.includes(`# python ${fingerprint(...inputs)} `)) return false;
		const name = Bun.TOML.parse(read("pyproject.toml")).project.name;
		const location = run(".venv/bin/python", "-I", "-c", "import importlib.metadata,sys;print(importlib.metadata.distribution(sys.argv[1]).read_text('direct_url.json'))", name);
		if (location.status !== 0 || !location.stdout.trim().startsWith("{")) return false;
		const link = JSON.parse(location.stdout);
		return link.dir_info?.editable === true && link.url === Bun.pathToFileURL(root).href && run(...check, "--no-install-project", "--inexact").status === 0;
	};
	if (!synced()) {
		if (check) missing("Python dependencies");
		if (!offline) delete process.env.UV_OFFLINE;
		const repair = existsSync(".venv") ? absent().flatMap(name => ["--reinstall-package", name]) : [];
		install("uv", "sync", "--link-mode=copy", ...(existsSync("uv.lock") ? ["--locked"] : []), ...(offline ? ["--offline"] : []), ...repair);
		if (!synced()) fail("Python dependencies do not match uv.lock");
	}
}
if (rust) {
	inputs.push("rust-toolchain.toml", "Cargo.toml", "Cargo.lock", "xtask/Cargo.toml", "deny.toml");
	const ready = () => spawnSync("cargo", ["metadata", "--frozen", "--format-version=1"], { stdio: "ignore" }).status === 0;
	if (!ready()) {
		if (check) missing("Cargo dependencies");
		if (!offline) delete process.env.CARGO_NET_OFFLINE;
		install("cargo", "fetch", ...(existsSync("Cargo.lock") ? ["--locked"] : []), ...(offline ? ["--offline"] : []));
		if (!ready()) fail("Cargo dependencies do not match Cargo.lock");
	}
	const advisories = () => run("cargo", "deny", "--frozen", "check", "advisories");
	const db = advisories();
	if (db.status !== 0) {
		if (offline || !/FETCH_HEAD|advisory database|advisory-db|stale/i.test(db.stderr)) fail(db.stderr);
		delete process.env.CARGO_NET_OFFLINE;
		install("cargo", "deny", "fetch", "db");
		const retry = advisories();
		if (retry.status !== 0) fail(retry.stderr);
	}
}
const quote = value => `'${value.replaceAll("'", "'\\''")}'`;
const kind = pkg.name === "dunst-alchemy" ? "alchemy" : python ? "python" : rust ? "rust" : "bun";
const contents = [
	`# bun ${bunKey()}`,
	`# ${kind} ${fingerprint(...inputs)} ${JSON.stringify(pins)}`,
	...Object.entries(env).map(([name, value]) => `export ${name}=${quote(value)}`),
	`export TURBO_BINARY_PATH=${quote(binary())}`,
	`export PATH=${quote([...(python ? [resolve(".venv/bin")] : []), ...dirs, resolve("node_modules/.bin")].join(":"))}:"$PATH"`, "",
].join("\n");
if (contents !== previous) {
	if (check) missing(record);
	mkdirSync(".dunst", { recursive: true });
	const temp = `${record}.${process.pid}`;
	writeFileSync(temp, contents);
	renameSync(temp, record);
}
BUN
