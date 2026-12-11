// Node-env smoke test for bridge/agent.mjs: spawns the real MCP stdio
// server and drives it through initialize -> tools/list -> tools/call.
// HOME is redirected to a temp dir so the bridge identity config never
// touches the developer's real ~/.config/scatterboard-agent.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const here = fileURLToPath(new URL("..", import.meta.url));
const AGENT = join(here, "bridge", "agent.mjs");
// agent.mjs imports the bridge's own deps; without `npm --prefix bridge ci`
// the spawn dies on import and the suite would only fail after the hook
// timeout. Skip instead so a bare `npm test` stays green.
const BRIDGE_DEPS = existsSync(join(here, "bridge", "node_modules", "ws"));

function freePort() {
	return new Promise((resolve, reject) => {
		const s = createServer();
		s.listen(0, "127.0.0.1", () => {
			const { port } = s.address();
			s.close(() => resolve(port));
		});
		s.on("error", reject);
	});
}

let proc;
let buf = "";
const waiters = [];

function send(msg) {
	proc.stdin.write(`${JSON.stringify(msg)}\n`);
}

function nextMessage() {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error("agent.mjs timed out")), 15000);
		waiters.push({
			resolve: (m) => {
				clearTimeout(timer);
				resolve(m);
			},
			reject: (e) => {
				clearTimeout(timer);
				reject(e);
			},
		});
	});
}

function rpc(id, method, params) {
	const p = nextMessage();
	send({ jsonrpc: "2.0", id, method, params });
	return p;
}

let home;
let port;

let errTail = "";

beforeAll(async () => {
	if (!BRIDGE_DEPS) return;
	home = mkdtempSync(join(tmpdir(), "sb-agent-"));
	port = await freePort();
	proc = spawn(process.execPath, [AGENT, `--port=${port}`, "--token=testtoken"], {
		env: { ...process.env, HOME: home },
		stdio: ["pipe", "pipe", "pipe"],
	});
	proc.stdout.on("data", (chunk) => {
		buf += chunk.toString("utf8");
		let idx;
		for (;;) {
			idx = buf.indexOf("\n");
			if (idx < 0) break;
			const line = buf.slice(0, idx).trim();
			buf = buf.slice(idx + 1);
			if (!line) continue;
			const msg = JSON.parse(line);
			const w = waiters.shift();
			if (w) w.resolve(msg);
		}
	});
	proc.stderr.on("data", (d) => {
		errTail = (errTail + d.toString("utf8")).slice(-2000);
	});
	// Wait for the "on ws://" banner before speaking MCP. An early exit
	// (missing deps, bad flag) fails fast instead of burning the timeout.
	await new Promise((resolve, reject) => {
		const t = setTimeout(
			() => reject(new Error(`agent.mjs did not start. stderr: ${errTail}`)),
			10000,
		);
		const onExit = (code) => {
			clearTimeout(t);
			reject(new Error(`agent.mjs exited (${code}) before banner. stderr: ${errTail}`));
		};
		proc.once("exit", onExit);
		proc.stderr.on("data", function onData(d) {
			if (d.toString().includes("ws://127.0.0.1")) {
				clearTimeout(t);
				proc.removeListener("exit", onExit);
				proc.stderr.off("data", onData);
				resolve();
			}
		});
	});
});

afterAll(() => {
	proc?.kill();
	if (home) rmSync(home, { recursive: true, force: true });
});

describe.skipIf(!BRIDGE_DEPS)("agent.mjs MCP stdio server", () => {
	it("completes the initialize handshake", async () => {
		const res = await rpc(1, "initialize", {
			protocolVersion: "2025-03-26",
			capabilities: {},
			clientInfo: { name: "vitest", version: "0" },
		});
		expect(res.result.serverInfo.name).toBe("scatterboard-agent");
		expect(res.result.capabilities.tools).toBeDefined();
	});

	it("lists the sb_* tool surface", async () => {
		send({ jsonrpc: "2.0", method: "notifications/initialized" });
		const res = await rpc(2, "tools/list", {});
		const names = res.result.tools.map((t) => t.name);
		expect(names).toContain("sb_status");
		expect(names).toContain("sb_open");
		expect(names).toContain("sb_create");
		expect(names).toContain("sb_search");
		expect(names.length).toBeGreaterThan(25);
		for (const t of res.result.tools) {
			expect(t.inputSchema.type).toBe("object");
		}
	});

	it("sb_status reports no session and the pinned pairing token", async () => {
		const res = await rpc(3, "tools/call", { name: "sb_status", arguments: {} });
		const payload = JSON.parse(res.result.content[0].text);
		expect(payload.connected).toBe(false);
		expect(payload.port).toBe(port);
		expect(payload.pairUrl).toContain(`agent=testtoken`);
		expect(payload.bridgeId).toBeTruthy();
		expect(payload.agentKey).toBeTruthy();
	});

	it("app-backed tools fail cleanly with no-app before pairing", async () => {
		const res = await rpc(4, "tools/call", { name: "sb_boards", arguments: {} });
		expect(res.result.isError).toBe(true);
		expect(res.result.content[0].text).toContain("no-app");
	});

	it("unknown tools return an isError result, not a crash", async () => {
		const res = await rpc(5, "tools/call", { name: "sb_nope", arguments: {} });
		expect(res.result.isError).toBe(true);
		expect(res.result.content[0].text).toContain("unknown tool");
	});
});
