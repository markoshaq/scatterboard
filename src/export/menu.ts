import { t } from "../strings";
import { ICONS } from "../ui/icons";
import { haspopup, openToolPopup, type ToolPopup } from "../ui/popup";
import { selectWrap } from "../ui/util";

interface ExportMenuApi {
	hasMedia(): boolean;
	scope(): boolean;
	onScope(subs: boolean): void;
	backdrop(): "dots" | "plain" | "none";
	onBackdrop(b: "dots" | "plain" | "none"): void;
	scale(): number;
	onScale(scale: number): void;
	onPng(): void;
	onPdf(): void;
	onDoc(kind: "doc" | "md" | "txt"): void;
	onFiles(): void;
	onJson(): void;
}

// Topbar Export menu: sectioned popup matching the View menu's shape.
// The scope selector stays open; action rows close it.
export function openExportMenu(anchor: HTMLElement, api: ExportMenuApi): ToolPopup {
	haspopup(anchor, "menu");
	const node = document.createElement("div");
	node.className = "menu-body";
	node.setAttribute("role", "menu");
	const pop = openToolPopup(anchor, node, true);

	const head = (text: string) => {
		const h = document.createElement("div");
		h.className = "ts-head";
		h.setAttribute("role", "presentation");
		h.textContent = text;
		node.appendChild(h);
	};
	const row = (label: string, icon: string, onPick: () => void, disabled = false) => {
		const r = document.createElement("button");
		r.type = "button";
		r.className = "pop-row";
		r.setAttribute("role", "menuitem");
		r.disabled = disabled;
		const ic = document.createElement("span");
		ic.className = "pop-icon";
		ic.innerHTML = icon;
		const lab = document.createElement("span");
		lab.className = "pop-label";
		lab.textContent = label;
		r.append(ic, lab);
		r.addEventListener("click", () => {
			pop.close();
			onPick();
		});
		node.appendChild(r);
	};

	head(t("exImgHead"));
	row(t("exPng"), ICONS.image, api.onPng);
	row(t("exPdf"), ICONS.file, api.onPdf);

	head(t("exTextHead"));
	row(t("exWord"), ICONS.document, () => api.onDoc("doc"));
	row(t("exMd"), ICONS.txCode, () => api.onDoc("md"));
	row(t("exTxt"), ICONS.title, () => api.onDoc("txt"));

	head(t("exFilesHead"));
	row(t("exFiles"), ICONS.download, api.onFiles, !api.hasMedia());
	row(t("exJson"), ICONS.txCode, api.onJson);

	// Scope selector: a setting, not an action. Stays open on change.
	const scope = document.createElement("div");
	scope.className = "ex-scope";
	const scopeLab = document.createElement("span");
	scopeLab.className = "ex-scope-label";
	scopeLab.textContent = t("exScope");
	const sel = document.createElement("select");
	for (const [subs, label] of [
		[false, t("exScopeThis")],
		[true, t("exScopeSubs")],
	] as [boolean, string][]) {
		const o = document.createElement("option");
		o.value = String(subs);
		o.textContent = label;
		sel.appendChild(o);
	}
	sel.value = String(api.scope());
	sel.addEventListener("change", () => api.onScope(sel.value === "true"));
	scope.append(scopeLab, selectWrap(sel, t("exScope")));
	node.appendChild(scope);

	// Backdrop selector: image exports only, but kept beside scope so
	// both settings read as one "how should this look" row.
	const bg = document.createElement("div");
	bg.className = "ex-scope";
	const bgLab = document.createElement("span");
	bgLab.className = "ex-scope-label";
	bgLab.textContent = t("exBackdrop");
	const bgSel = document.createElement("select");
	for (const [v, label] of [
		["dots", t("exBgDots")],
		["plain", t("exBgPlain")],
		["none", t("exBgNone")],
	] as ["dots" | "plain" | "none", string][]) {
		const o = document.createElement("option");
		o.value = v;
		o.textContent = label;
		bgSel.appendChild(o);
	}
	bgSel.value = api.backdrop();
	bgSel.addEventListener("change", () => api.onBackdrop(bgSel.value as "dots" | "plain" | "none"));
	bg.append(bgLab, selectWrap(bgSel, t("exBackdrop")));
	node.appendChild(bg);

	// Resolution selector: image exports rasterize at scale x board px.
	const res = document.createElement("div");
	res.className = "ex-scope";
	const resLab = document.createElement("span");
	resLab.className = "ex-scope-label";
	resLab.textContent = t("exScale");
	const resSel = document.createElement("select");
	for (const s of [1, 2, 3, 4]) {
		const o = document.createElement("option");
		o.value = String(s);
		o.textContent = `${s}x`;
		resSel.appendChild(o);
	}
	resSel.value = String(api.scale());
	resSel.addEventListener("change", () => api.onScale(Number(resSel.value)));
	res.append(resLab, selectWrap(resSel, t("exScale")));
	node.appendChild(res);
	return pop;
}
