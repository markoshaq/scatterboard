// @vitest-environment happy-dom

import { describe, expect, it } from "vitest";
import { htmlToMarkdown, htmlToWordDoc, plainTextOf } from "../src/editor/export";
import { imgModeFromHash, imgModeParam } from "../src/editor/imgmode";

function el(html: string): HTMLElement {
	const d = document.createElement("div");
	d.innerHTML = html;
	return d;
}

describe("htmlToMarkdown", () => {
	it("emits a title heading and block separation", () => {
		const md = htmlToMarkdown(el("<p>one</p><p>two</p>"), "My Doc");
		expect(md).toBe("# My Doc\n\none\n\ntwo\n");
	});

	it("maps headings, emphasis, strike and underline", () => {
		const md = htmlToMarkdown(
			el("<h2>Title</h2><p><b>bold</b> <i>it</i> <s>gone</s> <u>under</u></p>"),
		);
		expect(md).toContain("## Title");
		expect(md).toContain("**bold**");
		expect(md).toContain("*it*");
		expect(md).toContain("~~gone~~");
		expect(md).toContain("under");
		expect(md).not.toContain("<u>");
	});

	it("escapes markdown metacharacters in text", () => {
		const md = htmlToMarkdown(el("<p>1 * 2 = 2 and [x]</p>"));
		expect(md).toContain("\\*");
		expect(md).toContain("\\[");
	});

	it("renders lists with nested indentation and ordered numbering", () => {
		const md = htmlToMarkdown(
			el("<ul><li>a<ul><li>b</li></ul></li><li>c</li></ul><ol><li>one</li><li>two</li></ol>"),
		);
		expect(md).toContain("- a");
		expect(md).toContain("  - b");
		expect(md).toContain("- c");
		expect(md).toContain("1. one");
		expect(md).toContain("2. two");
	});

	it("renders links, inline code and fenced code", () => {
		const md = htmlToMarkdown(
			el(
				'<p><a href="https://x.test">site</a> <code>const a = 1;</code></p><pre>line1\nline2</pre>',
			),
		);
		expect(md).toContain("[site](https://x.test)");
		expect(md).toContain("`const a = 1;`");
		expect(md).toContain("```\nline1\nline2\n```");
	});

	it("widens the code fence when the code contains backticks", () => {
		const md = htmlToMarkdown(el("<p><code>a `b` c</code></p>"));
		expect(md).toContain("``a `b` c``");
	});

	it("escapes parens in link targets and drops empty links", () => {
		const md = htmlToMarkdown(el('<p><a href="https://x.test/a(b)">p</a> <a>nolink</a></p>'));
		expect(md).toContain("[p](https://x.test/a\\(b\\))");
		expect(md).toContain("nolink");
		expect(md).not.toContain("nolink](");
	});

	it("prefixes blockquote lines and emits hr", () => {
		const md = htmlToMarkdown(el("<blockquote><p>quoted</p></blockquote><hr>"));
		expect(md).toContain("> quoted");
		expect(md).toContain("---");
	});

	it("skips script/style content inline", () => {
		const md = htmlToMarkdown(el("<p>ok<script>evil()</script><style>x{}</style></p>"));
		expect(md).toContain("ok");
		expect(md).not.toContain("evil");
		expect(md).not.toContain("x{}");
	});

	it("escapes text that looks like a list marker at line start", () => {
		const md = htmlToMarkdown(el("<p>- not a list\n1. also not</p>"));
		expect(md).toContain("\\- not a list");
		expect(md).toContain("\\1. also not");
	});
});

describe("plainTextOf + htmlToWordDoc", () => {
	it("plainTextOf prefixes the title", () => {
		const txt = plainTextOf(el("<p>body</p>"), "T");
		expect(txt.startsWith("T\n\n")).toBe(true);
		expect(txt).toContain("body");
	});

	it("htmlToWordDoc escapes the title and wraps the body", () => {
		const doc = htmlToWordDoc("a<b", "<p>hi</p>");
		expect(doc).toContain("<title>a&lt;b</title>");
		expect(doc).toContain("<p>hi</p>");
		expect(doc.startsWith("<!DOCTYPE html>")).toBe(true);
	});
});

describe("imgmode", () => {
	it("maps hash params to modes and back", () => {
		location.hash = "#/e/abc?editing-drawing";
		expect(imgModeFromHash()).toBe("draw");
		location.hash = "#/e/abc?editing-background";
		expect(imgModeFromHash()).toBe("bg");
		location.hash = "#/e/abc";
		expect(imgModeFromHash()).toBe("edit");
		expect(imgModeParam("draw")).toBe("?editing-drawing");
		expect(imgModeParam("edit")).toBe("?editing");
		expect(imgModeParam("bg")).toBe("?editing-background");
		location.hash = "";
	});
});
