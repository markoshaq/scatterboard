// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { crumbJumpLists } from "../src/app/boards";
import type { Board, Doc, ID } from "../src/state/schema";

const board = (id: string, parentId: string | null, modifiedAt = 0): Board => ({
	id: id as ID,
	title: id,
	parentId: (parentId as ID | null) ?? null,
	grid: false,
	createdAt: 0,
	modifiedAt,
});

const doc = (boards: Board[]): Doc => ({
	boards: Object.fromEntries(boards.map((b) => [b.id, b])),
	elements: {},
	labels: {},
	trash: {},
	templates: {},
	seq: 0,
});

describe("crumbJumpLists", () => {
	const tree = doc([
		board("root1", null, 5),
		board("root2", null, 9),
		board("root3", null, 1),
		board("kid1", "root1", 4),
		board("kid2", "root1", 8),
		board("kid3", "root1", 2),
		board("grand", "kid1", 3),
	]);

	it("lists siblings under the same parent, newest modified first, crumb excluded", () => {
		const { parent, siblings } = crumbJumpLists(tree, "kid2" as ID, []);
		expect(parent?.id).toBe("root1");
		expect(siblings.map((b) => b.id)).toEqual(["kid1", "kid3"]);
	});

	it("sibling cap keeps the twelve most recently modified", () => {
		const many = doc([
			board("me", "p"),
			...Array.from({ length: 15 }, (_, i) => board(`s${i}`, "p", i)),
		]);
		const { siblings } = crumbJumpLists(many, "me" as ID, []);
		expect(siblings).toHaveLength(12);
		expect(siblings[0]!.id).toBe("s14");
		expect(siblings.some((b) => b.id === "s2")).toBe(false);
	});

	it("root crumb has no parent and siblings are the other roots", () => {
		const { parent, siblings } = crumbJumpLists(tree, "root1" as ID, []);
		expect(parent).toBeNull();
		expect(siblings.map((b) => b.id)).toEqual(["root2", "root3"]);
	});

	it("recents skip the crumb, the parent and listed siblings, keep order", () => {
		const recents = ["kid1", "root2", "kid2", "gone", "grand", "root3"] as ID[];
		const { recent } = crumbJumpLists(tree, "kid2" as ID, recents);
		expect(recent.map((b) => b.id)).toEqual(["root2", "grand", "root3"]);
	});

	it("recents cap at eight", () => {
		const wide = doc([
			board("me", "p"),
			...Array.from({ length: 12 }, (_, i) => board(`r${i}`, null, i)),
		]);
		const recents = Array.from({ length: 12 }, (_, i) => `r${i}`) as ID[];
		const { recent } = crumbJumpLists(wide, "me" as ID, recents);
		expect(recent).toHaveLength(8);
		expect(recent[0]!.id).toBe("r0");
	});

	it("unknown crumb id yields empty lists", () => {
		const out = crumbJumpLists(tree, "nope" as ID, ["root2" as ID]);
		expect(out).toEqual({ parent: null, siblings: [], recent: [] });
	});
});
