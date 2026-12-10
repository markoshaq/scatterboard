import { defineConfig } from "vitest/config";
import pkg from "./package.json";

export default defineConfig({
	base: process.env.SCATTERBOARD_BASE ?? "./",
	define: {
		__BUILD_ID__: JSON.stringify(String(Date.now())),
		__APP_VERSION__: JSON.stringify(pkg.version),
	},
	build: {
		target: "es2022",
	},
	test: {
		coverage: {
			provider: "v8",
			reporter: ["text", "html"],
			thresholds: {
				lines: 45,
				"src/state/**": { lines: 80 },
				"src/persist/**": { lines: 70 },
				"src/agent/**": { lines: 70 },
				"src/app/**": { lines: 40 },
				"src/cards/**": { lines: 50 },
				"src/cards/table/**": { lines: 30 },
				"src/cards/table.ts": { lines: 20 },
				"src/canvas/**": { lines: 55 },
				"src/editor/**": { lines: 30 },
				"src/export/**": { lines: 65 },
				"src/ingest/**": { lines: 50 },
				"src/ui/**": { lines: 20 },
			},
		},
	},
});
