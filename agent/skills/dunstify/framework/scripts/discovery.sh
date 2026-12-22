#!/bin/sh
set -eu
exec bun --no-install --no-env-file - "$@" <<'BUN'
import { ok, deepStrictEqual, equal } from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { relative } from "node:path";

const [language] = Bun.argv.slice(2);
const read = path => readFileSync(path, "utf8");
const run = (tool, ...args) => execFileSync(tool, args, { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
const files = pattern => [...new Bun.Glob(pattern).scanSync({ onlyFiles: true })];
const requireFiles = (expected, found, tool) => {
  ok(expected.length, `${tool}: expected sources, found none`);
  const missing = expected.filter(path => !found.has(path));
  deepStrictEqual(missing, [], `${tool} excluded files: ${missing.join(", ")}`);
};
if (language === "oxlint") {
  const args = Bun.argv.slice(3);
  const json = args[0] === "--format=json";
  if (!json) args.unshift("--format=json");
  const cleanCoverage = stdout => {
    let report;
    try { report = JSON.parse(stdout); } catch { return; }
    const { number_of_files: files, number_of_rules: rules, diagnostics } = report ?? {};
    if (Number.isSafeInteger(files) && files > 0 && Number.isSafeInteger(rules) && rules > 0 &&
        Array.isArray(diagnostics) && !diagnostics.length) return { files, rules };
  };
  const check = () => {
    const { status, stdout, stderr, error } = spawnSync("oxlint", args, { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
    if (error) throw error;
    return { status, stdout, stderr, coverage: status === 0 && cleanCoverage(stdout) };
  };
  const first = check();
  const retry = first.coverage && /^context canceled(?:\r?\n)?$/u.test(first.stderr);
  const lint = retry ? check() : first;
  if (!lint.coverage || lint.stderr) {
    process.stderr.write(lint.stderr || (lint.status === 0 ? "Oxlint did not complete cleanly\n" : ""));
    process.stdout.write(lint.stdout);
    process.exit(lint.status || 1);
  }
  if (retry) deepStrictEqual(lint.coverage, first.coverage, "Oxlint coverage changed on retry");
  process.stdout.write(json ? lint.stdout : `Oxlint checked ${lint.coverage.files} files\n`);
  process.exit(0);
}
const rustSources = () => [...files("src/**/*.rs"), ...files("xtask/{src,tests}/**/*.rs")];
if (language === "rust-format") {
  const output = run("cargo", "fmt", "--all", "--", "--check", "--verbose");
  const checked = new Set(output.split("\n").filter(line => line.startsWith("Formatting ")).map(line => relative(".", line.slice("Formatting ".length))));
  requireFiles(rustSources(), checked, "cargo fmt");
  process.exit(0);
}
const inputs = [];
const manifest = JSON.parse(read("package.json"));
const root = language === "root";
const entry = root ? "node tools/workspace.mjs" : "node tools/workspace.ts";
for (const name of ["dev", "gates", "check", "check:cold", "verify-workspace"]) {
  equal(manifest.scripts[name], name === "verify-workspace" ? entry : entry + " " + name, `Restore the public ${name} command`);
}
if (language === "python") {
  const filesInRuff = new Set(run("ruff", "check", "--show-files").trim().split("\n").map(path => relative(".", path)));
  inputs.push(...files("{src,tests,tools}/**/*.py"));
  requireFiles(inputs, filesInRuff, "ruff");
  const { basedpyright, pytest } = Bun.TOML.parse(read("pyproject.toml")).tool;
  deepStrictEqual(basedpyright.exclude, ["gate_fixtures"], "Review basedpyright exclusions");
  deepStrictEqual(basedpyright.include ?? ["."], ["."], "Review basedpyright roots");
  deepStrictEqual(pytest, {testpaths:["tests"]}, "Review pytest discovery");
  const tests = new Set(run("pytest", "--collect-only", "-q").split("\n").filter(line => line.includes("::")).map(line=>line.split("::")[0]));
  requireFiles(files("tests/**/test_*.py"), tests, "pytest");
} else if (language === "rust") {
  inputs.push(...rustSources());
  const meta = JSON.parse(run("cargo", "metadata", "--no-deps", "--frozen", "--format-version=1"));
  const targets = new Set(meta.packages.flatMap(pkg=>pkg.targets.filter(t=>t.test).map(t=>relative(".", t.src_path))));
  requireFiles(["src/main.rs", "xtask/tests/gates/main.rs"], targets, "cargo metadata");
  ok(files("src/**/*.rs").some(file => /#\[test\]/u.test(read(file))), "Missing application tests");
  ok(read("xtask/tests/gates/main.rs").includes("mod cases;"), "Gate cases not registered");
} else {
  const kit = language === "typescript";
  const typeFiles = JSON.parse(run("tsc", "--showConfig")).files;
  const expected = files(root ? "{lab,pilot}/**/*.ts" : kit ? "src/**/*.{ts,tsx}" : "{packages,test}/**/*.ts")
    .filter(file=>!root || !/^lab\/corpus\/[^/]+\/[^/]+\/src\//u.test(file));
  requireFiles(expected, new Set(typeFiles.map(path=>relative(".",path))), "tsc --showConfig");
  if (kit) inputs.push(...expected);
  else {
    const compiled = run("tsc", "--listFilesOnly").trim().split("\n").map(path => relative(".",path));
    inputs.push(...compiled.filter(path => !path.startsWith("node_modules/")));
    requireFiles(expected, new Set(inputs), "tsc --listFilesOnly");
  }
  if (kit || root) {
    const args = root ? ["pilot","lab","oxlint.config.ts"] : [];
    const lint = new Set(run("oxlint", "--debug=files", ...args).trim().split("\n"));
    requireFiles(expected, lint, "oxlint --debug=files");
  }
  const config = existsSync("bunfig.toml") ? Bun.TOML.parse(read("bunfig.toml")).test : undefined;
  const ignored = root ? ["templates/typescript/**","templates/rust/**","templates/python/**","templates/fixtures/**"] : [];
  deepStrictEqual(config?.pathIgnorePatterns ?? [], ignored, "Review excluded tests in bunfig.toml");
  ok(!config?.root && !config?.testNamePattern, "Review narrowed test discovery");
  for (const suite of root ? ["scripts","pilot","lab","templates"] : kit ? ["src","tools"] : ["packages","test"]) {
    const tests = files(suite + "/**/*.test.ts").filter(path=>!ignored.some(pattern=>new Bun.Glob(pattern).match(path)));
    ok(tests.some(path=>/\b(?:it|test)(?:\.(?:concurrent|each))*\s*\(/u.test(read(path))), `Empty test suite: ${suite}`);
  }
}
process.stdout.write(JSON.stringify(inputs));
BUN
