import * as Arr from "effect/Array";
import * as Option from "effect/Option";
import * as Str from "effect/String";

export type Graph = ReadonlyMap<string, ReadonlyArray<string>>;

export const coreFolders = ["src", "devtools", "agent/bin", "agent/extensions"];

const excludedFolders = ["devtools/oxlint/anti-slop/", "devtools/gates/fixtures/"];

export const isCore = (file: string) =>
	Arr.some(coreFolders, (folder) => Str.startsWith(`${folder}/`)(file)) &&
	!Arr.some(excludedFolders, (folder) => Str.startsWith(folder)(file));

export const isTest = Str.endsWith(".test.ts");

const transpiler = new Bun.Transpiler({ loader: "ts" });

const pathMention = /[\w.-]*\/[\w./-]+/gu;

const normalized = (path: string) =>
	Arr.join(
		Arr.reduce(Str.split(path, "/"), Arr.empty<string>(), (parts, part) => {
			if (part === "..") {
				return Arr.dropRight(parts, 1);
			}

			return part === "." || part === "" ? parts : Arr.append(parts, part);
		}),
		"/",
	);

const folderOf = (file: string) => Str.slice(0, Str.lastIndexOf("/")(file).pipe(Option.getOrElse(() => 0)))(file);

const resolved = (file: string, specifier: string) => {
	if (Str.startsWith("#src/")(specifier) || Str.startsWith("#devtools/")(specifier)) {
		return Option.some(Str.slice(1)(specifier));
	}

	return Str.startsWith(".")(specifier) ? Option.some(normalized(`${folderOf(file)}/${specifier}`)) : Option.none();
};

const importsOf = (file: string, code: string) =>
	Arr.getSomes(Arr.map(transpiler.scanImports(code), ({ path }) => resolved(file, path)));

const isNamedBy = (path: string) => {
	const nested = Str.includes("/")(path);

	return (file: string) =>
		file === path ||
		file === `${path}.ts` ||
		(nested && (Str.endsWith(`/${path}`)(file) || Str.endsWith(`/${path}.ts`)(file)));
};

const nameOf = (path: string) => Option.getOrElse(Arr.last(Str.split(path, "/")), () => path);

const namedIn = (files: ReadonlyArray<string>) => {
	const byName = Map.groupBy(files, nameOf);

	return (file: string, code: string) => {
		const mentions = Arr.dedupe(Option.getOrElse(Str.match(pathMention)(code), () => []));

		return Arr.flatMap(mentions, (mention) => {
			const candidates = [...(byName.get(nameOf(mention)) ?? []), ...(byName.get(`${nameOf(mention)}.ts`) ?? [])];
			const named = [isNamedBy(normalized(mention)), isNamedBy(normalized(`${folderOf(file)}/${mention}`))];

			return Arr.filter(candidates, (candidate) => Arr.some(named, (isNamed) => isNamed(candidate)));
		});
	};
};

export const graphOf = (sources: ReadonlyMap<string, string>): Graph => {
	const testNames = namedIn([...sources.keys()]);

	return new Map(
		Arr.map([...sources], ([file, code]) => {
			const named = isTest(file) ? testNames(file, code) : [];

			return [file, Arr.filter(Arr.dedupe([...importsOf(file, code), ...named]), (used) => used !== file)];
		}),
	);
};
