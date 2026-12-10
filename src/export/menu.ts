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

	// Scope selector: a setting, not an action. Stays open on click.
	const scope = document.createElement("div");
	scope.className = "ex-scope";
	const scopeLab = document.createElement("span");
	scopeLab.className = "ex-scope-label";
	scopeLab.textContent = t("exScope");
	const opts: [boolean, string][] = [
		[false, t("exScopeThis")],
		[true, t("exScopeSubs")],
	];
	const btns = opts.map(([subs, label]) => {
		const b = document.createElement("button");
		b.type = "button";
		b.className = "ex-scope-btn";
		b.textContent = label;
		b.setAttribute("role", "radio");
		b.addEventListener("click", () => {
			api.onScope(subs);
			sync();
		});
		scope.appendChild(b);
		return [b, subs] as const;
	});
	const sync = () => {
		const cur = api.scope();
		for (const [b, subs] of btns) {
			const on = subs === cur;
			b.classList.toggle("on", on);
			b.setAttribute("aria-checked", String(on));
		}
	};
	sync();
	scope.prepend(scopeLab);
	node.appendChild(scope);
	return pop;
}
