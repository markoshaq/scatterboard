import type { CardChrome } from "../cards/note";
import { openDuePopup } from "../ui/duepopup";
import { openToolPopup } from "../ui/popup";
import { toast } from "../ui/toast";
import { openMenuPopup, openReactionsPopup } from "../ui/toolpopups";

// CardEvents.chrome implementation: the ui/ popup surface cards are
// allowed to request. Lives in app/ so cards/ never imports chrome.
export function cardChrome(): CardChrome {
	return {
		duePopup: (o) => openDuePopup(o),
		reactionsPopup: (anchor, active, onToggle) => openReactionsPopup(anchor, active, onToggle),
		toolPopup: (anchor, node) => openToolPopup(anchor, node),
		menuPopup: (anchor, items, keepSelection, below) =>
			openMenuPopup(anchor, items, keepSelection, below),
		toast: (msg, tone) => toast(msg, tone),
	};
}
