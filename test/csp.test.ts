import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

// The CSP pins the inline theme boot script by hash instead of
// 'unsafe-inline'. Editing that script without updating the hash would
// silently block it in production (dark-mode flash returns), so pin
// the pin: the hash in the CSP must match the script on disk.
describe("CSP inline script hash", () => {
	it("matches the inline theme boot script", () => {
		const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
		const script = html.match(/<script>([\s\S]*?)<\/script>/);
		expect(script).toBeTruthy();
		const hash = createHash("sha256").update(script![1]!, "utf8").digest("base64");
		const csp = html.match(/script-src ([^;]*)/)![1];
		expect(csp).toContain(`'sha256-${hash}'`);
		expect(csp).not.toContain("unsafe-inline");
	});
});
