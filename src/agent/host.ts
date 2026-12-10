import type { Viewport, Rect } from "../canvas/viewport";
import type { Prefs } from "../persist/storage";
import type { Store } from "../state/store";
import type { Doc, Element, ID, PresentOpts } from "../state/schema";

// The slice of App the command surface needs; tests stub it, App
// satisfies it structurally.
export interface AgentHost {
	store: Store;
	prefs: Prefs;
	vp: Viewport;
	boardId: ID | null;
	agentConnected: boolean;
	doc: Doc;
	lockedView(): boolean;
	openBoard(id: ID): void;
	sel: ReadonlySet<ID>;
	setSelection(ids: Iterable<ID>): void;
	deleteSelection(): void;
	stampBoardColor(el: Element): void;
	scheduleSave(): void;
	editing: { endEdit(): void };
	layer: { rectOf(el: Element): Rect };
	panels: { deleteBoardCascade(id: ID): void };
	applyPrefs(): void;
	exporter: {
		snapshotPng(boardId?: ID, region?: Rect, scale?: number): Promise<Blob | null>;
		boardRaster(scale: number, region?: Rect): Promise<HTMLCanvasElement | null>;
		mediaZip(boardId: ID): Promise<Blob | null>;
	};
	blobStore: { put(id: ID, blob: Blob): Promise<void> };
	flush(): Promise<void>;
	presenting: boolean;
	enterPresent(): void;
	exitPresent(): void;
	setPresentOpts(o: PresentOpts): void;
}
