import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// cards/ must stay mountable without app chrome: the only ui/ modules it
// may import are leaf helpers (theme colors, icon glyphs, the
// contenteditable rich-text ops, board-icon mounting). Popups, toasts
// and panels go through CardEvents.chrome instead; a regression here
// re-couples the card layer to the chrome layer.
const ALLOWED_UI = new Set(["theme", "icons", "richtext", "boardicons"]);

const CARDS_DIR = fileURLToPath(new URL("../src/cards", import.meta.url));

function* tsFiles(dir: string): Generator<string> {
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const p = join(dir, entry.name);
		if (entry.isDirectory()) yield* tsFiles(p);
		else if (entry.name.endsWith(".ts")) yield p;
	}
}

describe("cards/ ui import boundary", () => {
	it("only imports leaf ui helpers, never chrome", () => {
		const offenders: string[] = [];
		for (const file of tsFiles(CARDS_DIR)) {
			const src = readFileSync(file, "utf8");
			for (const m of src.matchAll(/from\s+["'](?:\.\.\/)+ui\/([\w/]+)["']/g)) {
				const mod = m[1]!.split("/")[0]!;
				if (!ALLOWED_UI.has(mod)) {
					offenders.push(`${file.slice(CARDS_DIR.length + 1)} -> ui/${m[1]}`);
				}
			}
		}
		expect(offenders).toEqual([]);
	});
});
