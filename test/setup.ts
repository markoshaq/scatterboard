// happy-dom cannot load iframe pages; embed card mounts log a
// DOMException through happy-dom's page console, which is the raw
// Node console captured before vitest installs its interception, so
// neither onConsoleLog nor patching console.error reaches it. The
// write still lands on process.stderr, so filter it there.
const origWrite = process.stderr.write.bind(process.stderr);
process.stderr.write = ((chunk: unknown, ...rest: unknown[]) => {
	if (typeof chunk === "string" && chunk.includes("Iframe page loading is disabled")) {
		return true;
	}
	return (origWrite as (...args: unknown[]) => boolean)(chunk, ...rest);
}) as typeof process.stderr.write;
