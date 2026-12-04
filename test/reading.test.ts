/**
 * Headless tests for the reading-view renderer, run against the HTML shapes
 * Obsidian produces for decimal lists (in jsdom).
 *
 * Run with: npm test
 */

import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { DecimatorSettings, DEFAULT_SETTINGS } from "../src/lists";
import { renderDecimalLists } from "../src/reading";

const dom = new JSDOM("<!doctype html><body></body>");
(globalThis as Record<string, unknown>).Node = dom.window.Node;
// Stand-in for Obsidian's global createSpan helper
(globalThis as Record<string, unknown>).createSpan = (options: { cls: string }) => {
	const span = dom.window.document.createElement("span");
	span.className = options.cls;
	return span;
};

/** Render `html` (one reading-view section) and describe each resulting line as "indent|text". */
function render(html: string, overrides: Partial<DecimatorSettings> = {}): { lines: string[]; el: HTMLElement } {
	const el = dom.window.document.createElement("div");
	el.innerHTML = html;
	renderDecimalLists(el, { ...DEFAULT_SETTINGS, ...overrides });
	const lines = Array.from(el.querySelectorAll<HTMLElement>(".decimator-line")).map((line) => {
		const indent = line.style.getPropertyValue("--decimator-indent") || "-";
		return `${indent}|${(line.textContent ?? "").trim()}`;
	});
	return { lines, el };
}

let failures = 0;
function test(name: string, fn: () => void) {
	try {
		fn();
		console.log(`  ✓ ${name}`);
	} catch (e) {
		failures++;
		console.log(`  ✗ ${name}\n${(e as Error).message}\n`);
	}
}

console.log("Reading view");

test("indents each item by its depth and drops the <br>s", () => {
	const { lines, el } = render('<p dir="auto">1.1 Overview<br>\n1.2 Requirements<br>\n1.2.1 Functional<br>\n1.3 Timeline</p>');
	assert.deepEqual(lines, ["0ch|1.1 Overview", "0ch|1.2 Requirements", "4ch|1.2.1 Functional", "0ch|1.3 Timeline"]);
	assert.equal(el.querySelectorAll("br").length, 0);
	assert.equal(el.textContent?.replace(/\s+/g, " "), "1.1 Overview 1.2 Requirements 1.2.1 Functional 1.3 Timeline");
});

test("follows the indent size setting", () => {
	const { lines } = render("<p>1.1 a<br>\n1.1.1 b<br>\n1.1.1.1 c</p>", { indentSize: 2 });
	assert.deepEqual(lines, ["0ch|1.1 a", "2ch|1.1.1 b", "4ch|1.1.1.1 c"]);
});

test("strict line breaks: splits lines at newlines in the text", () => {
	const { lines } = render("<p>1.1 a\n1.2 b\n1.2.1 c</p>");
	assert.deepEqual(lines, ["0ch|1.1 a", "0ch|1.2 b", "4ch|1.2.1 c"]);
});

test("styles the number, and keeps inline formatting in the text", () => {
	const { el } = render('<p>1.1 a <strong>bold</strong> b<br>\n1.1.1 see <a href="x">link</a></p>');
	const numbers = Array.from(el.querySelectorAll(".decimator-number")).map((n) => n.textContent);
	assert.deepEqual(numbers, ["1.1", "1.1.1"]);
	assert.equal(el.querySelector(".decimator-line strong")?.textContent, "bold");
	assert.equal(el.querySelectorAll(".decimator-line")[1].querySelector("a")?.textContent, "link");
});

test("number styling follows its setting", () => {
	const { el } = render("<p>1.1 a<br>\n1.2 b</p>", { styleNumbers: false });
	assert.equal(el.querySelectorAll(".decimator-number").length, 0);
	assert.equal(el.querySelectorAll(".decimator-item").length, 2);
});

test("leaves ordinary paragraphs untouched", () => {
	const html = "<p>Just some prose<br>\nover two lines, costing 1.5 million.</p>";
	const { el } = render(html);
	assert.equal(el.innerHTML, html);
});

test("prose lines inside a list keep their own line, unindented", () => {
	const { lines } = render("<p>1.1 a<br>\na note about it<br>\n1.1.1 b</p>");
	assert.deepEqual(lines, ["0ch|1.1 a", "-|a note about it", "4ch|1.1.1 b"]);
});

test("top-level numbers: bare numbers are the flush-left level", () => {
	const { lines } = render("<p>1 Intro<br>\n1.1 Background<br>\n1.1.1 Detail<br>\n2 Methods</p>", { topLevelNumbers: true });
	assert.deepEqual(lines, ["0ch|1 Intro", "4ch|1.1 Background", "8ch|1.1.1 Detail", "0ch|2 Methods"]);
});

test("top-level markdown list: items under '1.' indent relative to the list item", () => {
	const { lines, el } = render(
		'<ol><li data-line="0" dir="auto">Intro<br>\n1.1 Background<br>\n1.1.1 Detail</li><li data-line="3" dir="auto">Methods</li></ol>',
		{ topLevelNumbers: true }
	);
	assert.deepEqual(lines, ["-|Intro", "0ch|1.1 Background", "4ch|1.1.1 Detail"]);
	assert.equal(el.querySelectorAll("li")[1].innerHTML, "Methods");
});

test("letter roots", () => {
	assert.deepEqual(render("<p>A1.1 a<br>\nA1.1.1 b</p>").lines, []);
	assert.deepEqual(render("<p>A1.1 a<br>\nA1.1.1 b</p>", { letterRoots: true }).lines, ["0ch|A1.1 a", "4ch|A1.1.1 b"]);
});

test("skips code, and is safe to run twice", () => {
	const code = "<pre><code>1.1 a\n1.1.1 b</code></pre>";
	assert.equal(render(code).el.innerHTML, code);

	const { el } = render("<p>1.1 a<br>\n1.1.1 b</p>");
	const once = el.innerHTML;
	renderDecimalLists(el, DEFAULT_SETTINGS);
	assert.equal(el.innerHTML, once);
});

if (failures > 0) {
	console.log(`\n${failures} failed`);
	process.exit(1);
}
console.log("\nAll passed");
