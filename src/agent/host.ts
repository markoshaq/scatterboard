import type { Rect, Viewport } from "../canvas/viewport";
import type { Prefs } from "../persist/storage";
import type { Doc, Element, ID, PresentOpts } from "../state/schema";
import type { Store } from "../state/store";

// The slice of App the command surface needs; tests stub it, App
// satisfies it structurally. Collaborator-owned operations name the
// collaborator, not an App forward.
export interface AgentHost {
	store: Store;
	prefs: Prefs;
	vp: Viewport;
	boardId: ID | null;
	agentConnected: boolean;
	doc: Doc;
	lockedView(): boolean;
	routing: { openBoard(id: ID, filterQuery?: string): void };
	sel: ReadonlySet<ID>;
	selection: { setSelection(ids: Iterable<ID>): void };
	deletion: { deleteSelection(): void };
	creation: { stampBoardColor(el: Element): void };
	saver: { scheduleSave(): void; flush(): Promise<void> };
	editing: { endEdit(): void };
	layer: { rectOf(el: Element): Rect };
	boards: { deleteBoardCascade(id: ID): void };
	settings: { applyPrefs(): void };
	exporter: {
		snapshotPng(boardId?: ID, region?: Rect, scale?: number): Promise<Blob | null>;
		boardRaster(scale: number, region?: Rect): Promise<HTMLCanvasElement | null>;
		mediaZip(boardId: ID): Promise<Blob | null>;
		importBoardText(text: string, hostId?: ID | null): ID | null;
	};
	blobStore: { put(id: ID, blob: Blob): Promise<void> };
	presenting: boolean;
	present: {
		enter(): void;
		exit(): void;
		setOpts(o: PresentOpts): void;
	};
}
