// Registers the `scatterboard` MCP server into the config locations
// MCP clients actually read. Shared by `npx scatterboard-mcp install`
// (any directory) and `npm run agent:setup` (repo dev, --local).
//
// Targets (all the standard {mcpServers} shape):
//   - Devin user config (%APPDATA%\devin\config.json / ~/.config/devin)
//   - Windsurf, Cursor, Gemini CLI, Claude Desktop/Code when installed
//   - .devin/config.local.json in cwd (standalone CLI sessions)
// Codex (TOML), Zed (context_servers) and others use different shapes;
// the README shows the manual block for them.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, platform } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

// JSONC-tolerant parse: strips // and /* */ outside strings, then
// trailing commas (a `,` before } or ] outside strings).
export function parseJsonc(text) {
	let out = "";
	let inStr = false;
	let esc = false;
	for (let i = 0; i < text.length; i++) {
		const c = text[i];
		if (inStr) {
			out += c;
			if (esc) esc = false;
			else if (c === "\\") esc = true;
			else if (c === '"') inStr = false;
			continue;
		}
		if (c === '"') {
			inStr = true;
			out += c;
			continue;
		}
		if (c === "/" && text[i + 1] === "/") {
			while (i < text.length && text[i] !== "\n") i++;
			out += "\n";
			continue;
		}
		if (c === "/" && text[i + 1] === "*") {
			i += 2;
			while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i++;
			i++;
			continue;
		}
		out += c;
	}
	let stripped = "";
	inStr = false;
	esc = false;
	for (let i = 0; i < out.length; i++) {
		const c = out[i];
		if (inStr) {
			stripped += c;
			if (esc) esc = false;
			else if (c === "\\") esc = true;
			else if (c === '"') inStr = false;
			continue;
		}
		if (c === '"') {
			inStr = true;
			stripped += c;
			continue;
		}
		if (c === ",") {
			let j = i + 1;
			while (j < out.length && /\s/.test(out[j])) j++;
			if (out[j] === "}" || out[j] === "]") continue;
		}
		stripped += c;
	}
	return JSON.parse(stripped);
}

// The MCP server entry written into each config's mcpServers map.
export function mcpEntry({ local = false, isWin = platform() === "win32" } = {}) {
	if (local) {
		return { command: "node", args: [join(here, "agent.mjs").replaceAll("\\", "/")] };
	}
	// Bare `npx` does not spawn on Windows; go through cmd.
	return isWin
		? { command: "cmd", args: ["/c", "npx", "-y", "scatterboard-mcp"] }
		: { command: "npx", args: ["-y", "scatterboard-mcp"] };
}

// Every config file installMcp may write, in order. `exists` filters the
// optional host dirs; the Devin and project-local entries are unconditional.
export function installTargets({
	cwd = process.cwd(),
	home = homedir(),
	appData = process.env.APPDATA || join(homedir(), "AppData", "Roaming"),
	xdgConfig = process.env.XDG_CONFIG_HOME || join(homedir(), ".config"),
	platformName = platform(),
	exists = existsSync,
} = {}) {
	const isWin = platformName === "win32";
	const devinDir = isWin ? join(appData, "devin") : join(xdgConfig, "devin");
	const targets = [join(devinDir, "config.json")];

	// Other hosts sharing the {mcpServers} shape get the same entry when
	// their install dir exists (Windsurf may lack mcp_config.json yet,
	// Claude Code keeps user-scope servers in ~/.claude.json).
	const hostDirs = [
		[join(home, ".codeium", "windsurf"), "mcp_config.json"],
		[join(home, ".cursor"), "mcp.json"],
		[join(home, ".gemini"), "settings.json"],
		[
			isWin
				? join(appData, "Claude")
				: platformName === "darwin"
					? join(home, "Library", "Application Support", "Claude")
					: join(home, ".config", "Claude"),
			"claude_desktop_config.json",
		],
	];
	for (const [dir, file] of hostDirs) if (exists(dir)) targets.push(join(dir, file));
	const claudeJson = join(home, ".claude.json");
	if (exists(claudeJson)) targets.push(claudeJson);

	// Project-local Devin config only where a project actually lives.
	if (exists(join(cwd, ".devin")) || exists(join(cwd, "package.json"))) {
		targets.push(join(cwd, ".devin", "config.local.json"));
	}
	return targets;
}

export function installMcp({ local = false, cwd = process.cwd(), log = console.log } = {}) {
	const entry = mcpEntry({ local });

	const register = (file) => {
		let cfg = {};
		if (existsSync(file)) {
			try {
				cfg = parseJsonc(readFileSync(file, "utf8"));
			} catch {
				log(`  skip ${file} (unparseable; edit it by hand)`);
				return;
			}
			if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) {
				log(`  skip ${file} (unparseable; edit it by hand)`);
				return;
			}
		}
		if (!cfg.mcpServers || typeof cfg.mcpServers !== "object") cfg.mcpServers = {};
		const cur = cfg.mcpServers.scatterboard;
		if (
			cur &&
			cur.command === entry.command &&
			JSON.stringify(cur.args) === JSON.stringify(entry.args)
		) {
			log(`  ok   ${file} (already registered)`);
			return;
		}
		cfg.mcpServers.scatterboard = entry;
		mkdirSync(dirname(file), { recursive: true });
		writeFileSync(file, `${JSON.stringify(cfg, null, 2)}\n`);
		log(`  wrote ${file}`);
	};

	log("registering scatterboard MCP server:");
	for (const file of installTargets({ cwd })) register(file);

	log("\ndone. The sb_* tools appear in Devin sessions immediately (config is re-read per call);");
	log("other MCP clients may need a restart to pick up the new server.");
	log("Then: sb_status prints the pairing URL, sb_open pairs a browser tab.");
}
