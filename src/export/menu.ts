import { t } from "../strings";
import { ICONS } from "../ui/icons";
import { haspopup, openToolPopup, type ToolPopup } from "../ui/popup";

interface ExportMenuApi {
	hasMedia(): boolean;
	scope(): boolean;
	onScope(subs: boolean): void;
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
	const selWrap = document.createElement("div");
	selWrap.className = "set-select ex-scope-sel";
	const sel = document.createElement("select");
	sel.setAttribute("aria-label", t("exScope"));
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
	const chev = document.createElement("span");
	chev.className = "set-chev";
	chev.innerHTML = ICONS.chevDown;
	selWrap.append(sel, chev);
	scope.append(scopeLab, selWrap);
	node.appendChild(scope);
	return pop;
}
