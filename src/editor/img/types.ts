import type { DrawPad } from "../../draw/pad";
import type { Element, ImageDoc } from "../../state/schema";
import type { ImgMode } from "../imgmode";
import type { EditorScrim } from "../shell";

export interface ImgEditorCtx {
	doc(): ImageDoc | null;
	patch(doc: ImageDoc): void;
	// Swap modes: sets the hash; hashchange drives setMode on this overlay.
	nav(mode: ImgMode): void;
	exit(): void;
	ink?: boolean | undefined;
	onInkToggle?(ink: boolean): void;
}

// State shared by the three image-editor modes.
export interface ImgModeCtx {
	el: Element;
	mode: ImgMode;
	ctx: ImgEditorCtx;
	bmp: ImageBitmap | null;
	url: string | null;
	png: boolean;
	natW: number;
	natH: number;
	card: HTMLElement;
	scrim: EditorScrim;
	toolsEl: HTMLElement | null;
	pad: DrawPad | null;
}
