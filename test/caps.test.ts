import { describe, expect, it } from "vitest";
import { asColumnOverlay, asTableEditing, asTodoEditing } from "../src/cards/caps";
import type { CardView } from "../src/cards/note";

const stub = (methods: Record<string, unknown>) => methods as unknown as CardView;

describe("card capability probes", () => {
	it("asTableEditing gates on cellFocused", () => {
		expect(asTableEditing(stub({ cellFocused: () => true }))).not.toBeNull();
		expect(asTableEditing(stub({ id: "x" }))).toBeNull();
		expect(asTableEditing(undefined)).toBeNull();
	});

	it("asTodoEditing gates on focusedItemId", () => {
		expect(asTodoEditing(stub({ focusedItemId: () => null }))).not.toBeNull();
		expect(asTodoEditing(stub({ id: "x" }))).toBeNull();
		expect(asTodoEditing(undefined)).toBeNull();
	});

	it("asColumnOverlay gates on setLineSpans", () => {
		expect(asColumnOverlay(stub({ setLineSpans: () => {} }))).not.toBeNull();
		expect(asColumnOverlay(stub({ id: "x" }))).toBeNull();
		expect(asColumnOverlay(undefined)).toBeNull();
	});
});
