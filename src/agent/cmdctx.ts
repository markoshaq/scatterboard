import type { Action } from "../state/actions";
import type { Doc, Element, ID } from "../state/schema";
import type { Dict } from "./validate";
import type { AgentHost } from "./host";

// Shared context handed to command handlers so they can be grouped by
// domain without each one importing the whole API closure.
export interface CmdCtx {
	app: AgentHost;
	doc(): Doc;
	dispatch(a: Action): void;
	guard(): void;
	requireBoard(): ID;
	elView(el: Element): Dict;
	moveExtras(el: Element, newBoard: ID): Action[];
}
