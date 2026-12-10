import align from "./align.svg?raw";
import annotation from "./annotation.svg?raw";
import audio from "./audio.svg?raw";
import board from "./board.svg?raw";
import bot from "./bot.svg?raw";
import bringFront from "./bring-front.svg?raw";
import caption from "./caption.svg?raw";
import cardView from "./card-view.svg?raw";
import cellType from "./cell-type.svg?raw";
import check from "./check.svg?raw";
import chevDown from "./chev-down.svg?raw";
import closeIcon from "./close.svg?raw";
import color from "./color.svg?raw";
import column from "./column.svg?raw";
import comment from "./comment.svg?raw";
import copy from "./copy.svg?raw";
import crop from "./crop.svg?raw";
import dashed from "./dashed.svg?raw";
import distribute from "./distribute.svg?raw";
import documentIcon from "./document.svg?raw";
import dots from "./dots.svg?raw";
import download from "./download.svg?raw";
import draw from "./draw.svg?raw";
import embed from "./embed.svg?raw";
import eraser from "./eraser.svg?raw";
import exportIcon from "./export.svg?raw";
import ext from "./ext.svg?raw";
import file from "./file.svg?raw";
import fit from "./fit.svg?raw";
import flipH from "./flip-h.svg?raw";
import flipV from "./flip-v.svg?raw";
import formula from "./formula.svg?raw";
import gear from "./gear.svg?raw";
import heading from "./heading.svg?raw";
import help from "./help.svg?raw";
import icon from "./icon.svg?raw";
import image from "./image.svg?raw";
import inbox from "./inbox.svg?raw";
import indent from "./indent.svg?raw";
import info from "./info.svg?raw";
import ink from "./ink.svg?raw";
import insert from "./insert.svg?raw";
import kbd from "./kbd.svg?raw";
import labels from "./labels.svg?raw";
import line from "./line.svg?raw";
import lineEnd from "./line-end.svg?raw";
import lineStart from "./line-start.svg?raw";
import link from "./link.svg?raw";
import lock from "./lock.svg?raw";
import map from "./map.svg?raw";
import matte from "./matte.svg?raw";
import minimap from "./minimap.svg?raw";
import more from "./more.svg?raw";
import note from "./note.svg?raw";
import pen from "./pen.svg?raw";
import play from "./play.svg?raw";
import plus from "./plus.svg?raw";
import reactions from "./reactions.svg?raw";
import redo from "./redo.svg?raw";
import rotLeft from "./rot-left.svg?raw";
import route from "./route.svg?raw";
import search from "./search.svg?raw";
import selTool from "./sel-tool.svg?raw";
import sendBack from "./send-back.svg?raw";
import showValue from "./show-value.svg?raw";
import sketch from "./sketch.svg?raw";
import snap from "./snap.svg?raw";
import swatch from "./swatch.svg?raw";
import table from "./table.svg?raw";
import template from "./template.svg?raw";
import title from "./title.svg?raw";
import toBoard from "./to-board.svg?raw";
import todo from "./todo.svg?raw";
import trash from "./trash.svg?raw";
import txAssign from "./tx-assign.svg?raw";
import txBold from "./tx-bold.svg?raw";
import txBullet from "./tx-bullet.svg?raw";
import txCenter from "./tx-center.svg?raw";
import txCode from "./tx-code.svg?raw";
import txDue from "./tx-due.svg?raw";
import txItalic from "./tx-italic.svg?raw";
import txNumbered from "./tx-numbered.svg?raw";
import txStrike from "./tx-strike.svg?raw";
import txStyle from "./tx-style.svg?raw";
import txUnderline from "./tx-underline.svg?raw";
import undo from "./undo.svg?raw";
import unindent from "./unindent.svg?raw";
import unlink from "./unlink.svg?raw";
import upload from "./upload.svg?raw";
import video from "./video.svg?raw";

// Icon set as .svg files imported raw: consumers inject the strings via
// innerHTML, so the markup must stay self-contained <svg>...</svg>.
export const ICONS = {
	note,
	column,
	board,
	todo,
	heading,
	swatch,
	line,
	comment,
	color,
	labels,
	reactions,
	title,
	more,
	align,
	distribute,
	trash,
	lineStart,
	lineEnd,
	dashed,
	route,
	showValue,
	toBoard,
	search,
	close: closeIcon,
	copy,
	check,
	chevDown,
	inbox,
	txStyle,
	txBold,
	txItalic,
	txStrike,
	txUnderline,
	txBullet,
	txNumbered,
	txCenter,
	txCode,
	txDue,
	txAssign,
	embed,
	video,
	audio,
	map,
	image,
	file,
	upload,
	play,
	info,
	caption,
	download,
	document: documentIcon,
	sketch,
	annotation,
	draw,
	selTool,
	eraser,
	undo,
	redo,
	table,
	cellType,
	formula,
	cardView,
	insert,
	indent,
	unindent,
	export: exportIcon,
	crop,
	rotLeft,
	flipH,
	flipV,
	icon,
	gear,
	help,
	matte,
	kbd,
	lock,
	dots,
	fit,
	ext,
	bot,
	bringFront,
	sendBack,
	unlink,
	template,
	snap,
	minimap,
	ink,
	weight: pen,
	txLink: link,
	link,
	pen,
	addCol: plus,
	addRow: plus,
};

export function typeIcon(type: string): string {
	return (ICONS as Record<string, string>)[type] ?? ICONS.note;
}
