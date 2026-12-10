import { describe, expect, it } from "vitest";
import { installTargets, mcpEntry, parseJsonc } from "../bridge/install.mjs";

// Node-env suite for the bridge's JSONC-tolerant config parser; it is
// what keeps `scatterboard-mcp install` from corrupting user configs.
describe("parseJsonc", () => {
	it("parses plain JSON unchanged", () => {
		expect(parseJsonc('{"a":1,"b":[2,3],"c":{"d":"x"}}')).toEqual({
			a: 1,
			b: [2, 3],
			c: { d: "x" },
		});
	});

	it("strips line and block comments outside strings", () => {
		const out = parseJsonc(`{
      // comment line
      "a": 1, /* inline */ "b": "// not a comment",
      /* multi
         line */ "c": "/* also not */"
    }`);
		expect(out).toEqual({ a: 1, b: "// not a comment", c: "/* also not */" });
	});

	it("drops trailing commas before } and ]", () => {
		expect(parseJsonc('{"a":1, "b":[1,2,],}')).toEqual({ a: 1, b: [1, 2] });
		expect(parseJsonc('{"a": 1,\n\n  }')).toEqual({ a: 1 });
	});

	it("keeps commas inside strings", () => {
		expect(parseJsonc('{"u":"a,b}"}')).toEqual({ u: "a,b}" });
		expect(parseJsonc('{"u":"x,]"}')).toEqual({ u: "x,]" });
	});

	it("honours escaped quotes and backslashes inside strings", () => {
		expect(parseJsonc('{"q":"she said \\"hi // not comment\\""}')).toEqual({
			q: 'she said "hi // not comment"',
		});
		expect(parseJsonc('{"p":"C:\\\\tmp\\\\x"}')).toEqual({ p: "C:\\tmp\\x" });
	});

	it("rejects malformed input like JSON.parse", () => {
		expect(() => parseJsonc("{a:1}")).toThrow();
		expect(() => parseJsonc('{"a":}')).toThrow();
		expect(() => parseJsonc("")).toThrow();
	});
});

describe("mcpEntry", () => {
	it("npx form for published installs", () => {
		expect(mcpEntry({ local: false, isWin: false })).toEqual({
			command: "npx",
			args: ["-y", "scatterboard-mcp"],
		});
	});

	it("goes through cmd on Windows where bare npx cannot spawn", () => {
		expect(mcpEntry({ local: false, isWin: true })).toEqual({
			command: "cmd",
			args: ["/c", "npx", "-y", "scatterboard-mcp"],
		});
	});

	it("local form points node at this checkout's agent.mjs", () => {
		const e = mcpEntry({ local: true });
		expect(e.command).toBe("node");
		expect(e.args[0]).toMatch(/bridge\/agent\.mjs$/);
	});
});

describe("installTargets", () => {
	const home = "/home/u";
	const opts = {
		home,
		appData: "/appdata",
		xdgConfig: "/xdg",
		cwd: "/proj",
		platformName: "linux",
	};

	it("always writes the Devin user config first", () => {
		const t = installTargets({ ...opts, exists: () => false });
		expect(t[0]).toBe("/xdg/devin/config.json");
	});

	it("honours XDG_CONFIG_HOME for the Devin dir on linux", () => {
		const t = installTargets({ ...opts, exists: () => false });
		expect(t).toContain("/xdg/devin/config.json");
		expect(t).not.toContain("/home/u/.config/devin/config.json");
	});

	it("uses APPDATA for Devin and Claude on Windows", () => {
		const t = installTargets({
			...opts,
			platformName: "win32",
			exists: (p) => p.includes("Claude"),
		});
		expect(t[0]).toBe("/appdata/devin/config.json");
		expect(t).toContain("/appdata/Claude/claude_desktop_config.json");
	});

	it("uses the macOS Application Support path for Claude", () => {
		const t = installTargets({
			...opts,
			platformName: "darwin",
			exists: (p) => p.includes("Claude"),
		});
		expect(t).toContain("/home/u/Library/Application Support/Claude/claude_desktop_config.json");
	});

	it("only registers host configs whose install dir exists", () => {
		const t = installTargets({
			...opts,
			exists: (p) => p === "/home/u/.cursor" || p === "/home/u/.claude.json",
		});
		expect(t).toContain("/home/u/.cursor/mcp.json");
		expect(t).toContain("/home/u/.claude.json");
		expect(t).not.toContain("/home/u/.gemini/settings.json");
		expect(t).not.toContain("/home/u/.codeium/windsurf/mcp_config.json");
	});

	it("writes the project-local config only where a project lives", () => {
		const bare = installTargets({ ...opts, cwd: "/tmp", exists: () => false });
		expect(bare.some((f) => f.includes("config.local.json"))).toBe(false);
		const proj = installTargets({ ...opts, exists: (p) => p === "/proj/package.json" });
		expect(proj).toContain("/proj/.devin/config.local.json");
	});
});
