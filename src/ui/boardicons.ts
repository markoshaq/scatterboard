import { imageBlobUrl } from "../persist/blobs";
import { iconBlobRef } from "../state/schema";
import { must } from "../util";
import archive from "./boardicons/archive.svg?raw";
import bell from "./boardicons/bell.svg?raw";
import bolt from "./boardicons/bolt.svg?raw";
import book from "./boardicons/book.svg?raw";
import bookmark from "./boardicons/bookmark.svg?raw";
import box from "./boardicons/box.svg?raw";
import brush from "./boardicons/brush.svg?raw";
import bug from "./boardicons/bug.svg?raw";
import bulb from "./boardicons/bulb.svg?raw";
import calendar from "./boardicons/calendar.svg?raw";
import camera from "./boardicons/camera.svg?raw";
import cart from "./boardicons/cart.svg?raw";
import chart from "./boardicons/chart.svg?raw";
import chat from "./boardicons/chat.svg?raw";
import check from "./boardicons/check.svg?raw";
import clock from "./boardicons/clock.svg?raw";
import code from "./boardicons/code.svg?raw";
import coin from "./boardicons/coin.svg?raw";
import compass from "./boardicons/compass.svg?raw";
import doc from "./boardicons/doc.svg?raw";
import film from "./boardicons/film.svg?raw";
import fire from "./boardicons/fire.svg?raw";
import flag from "./boardicons/flag.svg?raw";
import folder from "./boardicons/folder.svg?raw";
import gamepad from "./boardicons/gamepad.svg?raw";
import gem from "./boardicons/gem.svg?raw";
import gift from "./boardicons/gift.svg?raw";
import globe from "./boardicons/globe.svg?raw";
import grid from "./boardicons/grid.svg?raw";
import heart from "./boardicons/heart.svg?raw";
import home from "./boardicons/home.svg?raw";
import image from "./boardicons/image.svg?raw";
import key from "./boardicons/key.svg?raw";
import leaf from "./boardicons/leaf.svg?raw";
import link from "./boardicons/link.svg?raw";
import list from "./boardicons/list.svg?raw";
import map from "./boardicons/map.svg?raw";
import medal from "./boardicons/medal.svg?raw";
import money from "./boardicons/money.svg?raw";
import moon from "./boardicons/moon.svg?raw";
import mountain from "./boardicons/mountain.svg?raw";
import music from "./boardicons/music.svg?raw";
import palette from "./boardicons/palette.svg?raw";
import paw from "./boardicons/paw.svg?raw";
import people from "./boardicons/people.svg?raw";
import pin from "./boardicons/pin.svg?raw";
import puzzle from "./boardicons/puzzle.svg?raw";
import rocket from "./boardicons/rocket.svg?raw";
import search from "./boardicons/search.svg?raw";
import shield from "./boardicons/shield.svg?raw";
import star from "./boardicons/star.svg?raw";
import sun from "./boardicons/sun.svg?raw";
import sword from "./boardicons/sword.svg?raw";
import tag from "./boardicons/tag.svg?raw";
import target from "./boardicons/target.svg?raw";
import tree from "./boardicons/tree.svg?raw";
import trophy from "./boardicons/trophy.svg?raw";
import user from "./boardicons/user.svg?raw";
import wave from "./boardicons/wave.svg?raw";
import wrench from "./boardicons/wrench.svg?raw";

// Board icon set: our own glyphs in the same stroke style as the rail
// icons, each with keyword tags for picker search and Recommended
// matching against board title words. Glyphs live as .svg files under
// boardicons/ imported raw (same markup contract as ui/icons).

interface BoardIcon {
	id: string;
	svg: string;
	kw: string[];
}

const B = (id: string, svg: string, kw: string[]): BoardIcon => ({
	id,
	svg,
	kw: [id, ...kw],
});

const BOARD_ICONS: BoardIcon[] = [
	B("flag", flag, ["goal", "milestone", "start", "ship", "launch", "mark"]),
	B("target", target, ["goal", "aim", "focus", "objective"]),
	B("rocket", rocket, ["launch", "ship", "release", "space", "fast"]),
	B("bulb", bulb, ["idea", "brainstorm", "think", "light", "concept"]),
	B("star", star, ["favorite", "feature", "best", "rate"]),
	B("heart", heart, ["love", "health", "fav", "like"]),
	B("bolt", bolt, ["fast", "power", "energy", "quick", "sprint"]),
	B("fire", fire, ["hot", "urgent", "streak", "burn"]),
	B("check", check, ["done", "todo", "task", "complete", "yes"]),
	B("list", list, ["todo", "tasks", "backlog", "plan", "items"]),
	B("calendar", calendar, ["date", "schedule", "week", "sprint", "plan"]),
	B("clock", clock, ["time", "deadline", "hours", "schedule"]),
	B("pin", pin, ["place", "map", "location", "mark"]),
	B("map", map, ["world", "travel", "level", "area", "route"]),
	B("compass", compass, ["explore", "direction", "research", "nav"]),
	B("search", search, ["find", "research", "look", "scan"]),
	B("book", book, ["docs", "read", "spec", "story", "lore", "notes"]),
	B("doc", doc, ["document", "write", "spec", "design", "gdd"]),
	B("chat", chat, ["talk", "feedback", "discuss", "review", "comment"]),
	B("people", people, ["team", "user", "person", "crew", "playtest"]),
	B("user", user, ["person", "me", "assignee", "profile"]),
	B("palette", palette, ["art", "color", "mood", "style", "visual", "moodboard"]),
	B("brush", brush, ["paint", "art", "draw", "concept", "sketch"]),
	B("image", image, ["picture", "ref", "reference", "screenshot", "asset", "moodboard"]),
	B("camera", camera, ["photo", "screenshot", "capture", "shot"]),
	B("film", film, ["video", "cutscene", "trailer", "movie", "anim"]),
	B("music", music, ["audio", "sound", "sfx", "song", "score"]),
	B("gamepad", gamepad, ["game", "play", "control", "gamedev", "dev"]),
	B("sword", sword, ["combat", "weapon", "fight", "rpg", "boss"]),
	B("shield", shield, ["defense", "armor", "safe", "protect"]),
	B("gem", gem, ["loot", "rare", "reward", "treasure", "epic"]),
	B("coin", coin, ["money", "currency", "economy", "shop", "gold"]),
	B("key", key, ["unlock", "secret", "access", "door"]),
	B("puzzle", puzzle, ["mechanic", "system", "fit", "piece", "design"]),
	B("grid", grid, ["level", "layout", "table", "tiles", "map"]),
	B("code", code, ["dev", "script", "tech", "program", "engine"]),
	B("bug", bug, ["fix", "issue", "qa", "test", "defect"]),
	B("wrench", wrench, ["tool", "fix", "build", "repair", "tune"]),
	B("box", box, ["asset", "pack", "package", "item", "kit"]),
	B("folder", folder, ["files", "project", "organize", "group"]),
	B("archive", archive, ["store", "old", "done", "keep"]),
	B("link", link, ["url", "ref", "web", "source"]),
	B("globe", globe, ["web", "world", "site", "online", "community"]),
	B("home", home, ["main", "start", "base", "hub"]),
	B("trophy", trophy, ["win", "award", "rank", "achievement", "goal"]),
	B("medal", medal, ["award", "badge", "rank", "win"]),
	B("chart", chart, ["stats", "data", "metrics", "progress", "analytics"]),
	B("money", money, ["budget", "cost", "finance", "cash"]),
	B("cart", cart, ["shop", "store", "buy", "market"]),
	B("tag", tag, ["label", "price", "category", "meta"]),
	B("bookmark", bookmark, ["save", "mark", "keep", "fav"]),
	B("bell", bell, ["alert", "notify", "remind", "ping"]),
	B("sun", sun, ["day", "bright", "weather", "light"]),
	B("moon", moon, ["night", "dark", "sleep", "evening"]),
	B("leaf", leaf, ["nature", "plant", "green", "eco", "forest"]),
	B("tree", tree, ["nature", "forest", "wood", "outdoor"]),
	B("wave", wave, ["water", "ocean", "sea", "flow"]),
	B("mountain", mountain, ["peak", "climb", "goal", "outdoor", "terrain"]),
	B("paw", paw, ["pet", "animal", "creature", "cat", "dog"]),
	B("gift", gift, ["reward", "present", "bonus", "surprise"]),
];

const BY_ID = new Map(BOARD_ICONS.map((i) => [i.id, i]));

function boardIcon(id: string): BoardIcon | undefined {
	return BY_ID.get(id);
}

// Recommended icons for a board title: match each word to keyword tags
// and flatten, deduped.
export function recommendedIcons(title: string, cap = 18): BoardIcon[] {
	const words = title
		.toLowerCase()
		.split(/[^a-z0-9]+/)
		.filter((w) => w.length > 1);
	const out: BoardIcon[] = [];
	const seen = new Set<string>();
	for (const w of words) {
		for (const ic of BOARD_ICONS) {
			if (seen.has(ic.id)) continue;
			if (ic.kw.some((k) => k.includes(w) || w.includes(k))) {
				seen.add(ic.id);
				out.push(ic);
				if (out.length >= cap) return out;
			}
		}
	}
	return out;
}

export function searchIcons(q: string): BoardIcon[] {
	const s = q.trim().toLowerCase();
	if (!s) return BOARD_ICONS;
	return BOARD_ICONS.filter((ic) => ic.kw.some((k) => k.includes(s)));
}

// Letters & numbers row: monogram of initials, each title letter,
// digits 0-9.
export function letterIcons(title: string): string[] {
	const words = title.trim().split(/\s+/).filter(Boolean);
	const out: string[] = [];
	// First char by code point: w[0]/charAt(0) halve a surrogate pair.
	const first = (w: string) => String.fromCodePoint(must(w.codePointAt(0))).toUpperCase();
	if (words.length) {
		const mono = words.slice(0, 2).map(first).join("");
		if (mono) out.push(mono);
	}
	for (const w of words.slice(0, 6)) {
		const c = first(w);
		if (!out.includes(c)) out.push(c);
	}
	for (let d = 0; d <= 9; d++) out.push(String(d));
	return out;
}

// Render a board icon into a container. 'g:' glyph, 'c:'/'e:' text,
// 'b:' image blob. Empty/undefined falls back to the title initial.
export function mountBoardIcon(host: HTMLElement, icon: string | undefined, title: string) {
	host.textContent = "";
	host.classList.remove("bicon-img");
	host.dataset.icon = icon ?? "";
	if (icon?.startsWith("g:")) {
		const ic = boardIcon(icon.slice(2));
		if (ic) {
			host.innerHTML = ic.svg;
			return;
		}
	}
	if (icon?.startsWith("c:") || icon?.startsWith("e:")) {
		host.textContent = icon.slice(2);
		return;
	}
	const ref = iconBlobRef(icon);
	if (ref) {
		host.classList.add("bicon-img");
		void imageBlobUrl(ref).then((u) => {
			// A re-mount may have swapped this host to a different icon while
			// the blob resolved; only attach if the value still matches.
			if (!u || !host.isConnected || host.dataset.icon !== icon) return;
			const img = document.createElement("img");
			img.src = u;
			img.alt = "";
			host.appendChild(img);
		});
		return;
	}
	// "?" is the fallback code point: codePointAt on an empty title is
	// undefined, and fromCodePoint(0) would render an invisible NUL.
	host.textContent = String.fromCodePoint(title.trim().codePointAt(0) ?? 63).toUpperCase();
}
