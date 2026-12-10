import type { SceneLine } from "../canvas/renderer";
import type { Rect } from "../canvas/viewport";
import type { CellType, ID, TableCell } from "../state/schema";
import type { CardView } from "./note";

// Capability surfaces the app layer uses on card views. Each interface
// is implemented by exactly one card type; the as* probes replace
// instanceof checks so app code depends on the contract, not the class.
// A probe checks one sentinel method: the interfaces only exist on
// their owning card, so presence implies the rest.

export interface TableEditing extends CardView {
	cellFocused(): boolean;
	focusedCell(): { r: number; c: number } | null;
	focusedCellData(): TableCell | null;
	startCellEdit(): void;
	patchFocused(patch: { [K in keyof TableCell]?: TableCell[K] | undefined }): void;
	setCellType(type: CellType | undefined): void;
	insertFormula(): void;
	insertRow(at: number): void;
	insertColumn(at: number): void;
	sortColumn(ci: number, dir: "asc" | "desc"): void;
	clearFocusedCell(): void;
	deleteFocusedRow(): void;
	deleteFocusedColumn(): void;
}

export interface TodoEditing extends CardView {
	focusedItemId(): string | null;
	openDueFor(itemId: string): void;
	toggleAssign(itemId: string): void;
}

export interface ColumnOverlay extends CardView {
	showInsert(beforeId: ID | null): void;
	hideInsert(): void;
	setLineSpans(rect: Rect, lines: SceneLine[]): void;
}

function hasMethod(v: CardView, key: string): boolean {
	return typeof (v as unknown as Record<string, unknown>)[key] === "function";
}

export function asTableEditing(v: CardView | undefined): TableEditing | null {
	return v && hasMethod(v, "cellFocused") ? (v as TableEditing) : null;
}

export function asTodoEditing(v: CardView | undefined): TodoEditing | null {
	return v && hasMethod(v, "focusedItemId") ? (v as TodoEditing) : null;
}

export function asColumnOverlay(v: CardView | undefined): ColumnOverlay | null {
	return v && hasMethod(v, "setLineSpans") ? (v as ColumnOverlay) : null;
}
