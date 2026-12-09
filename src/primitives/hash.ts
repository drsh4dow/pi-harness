import * as Effect from "effect/Effect";
import * as Hex from "effect/encoding/Hex";

export const sha256Hex = (text: string) =>
	Effect.map(
		Effect.promise(() => crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))),
		(digest) => Hex.encode(new Uint8Array(digest)),
	);
