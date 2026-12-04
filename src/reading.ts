/**
 * Reading-view rendering for decimal lists. "1.1" isn't markdown list syntax,
 * so markdown folds a decimal list into one paragraph and drops the leading
 * whitespace: reading view shows the items flat. This puts each item back on
 * its own line, indented by its depth, with the number styled like the editor.
 *
 * Plain DOM only (no Obsidian helpers), so it can be tested outside the app.
 */

import { DecimatorSettings, ParsedDecimal, parseDecimalNumber } from "./lists";

/** Child elements that end a container's own run of text (the rest is nested blocks). */
const BLOCK_TAGS = new Set(["P", "UL", "OL", "PRE", "BLOCKQUOTE", "TABLE"]);

interface RenderedLine {
	nodes: Node[];
	/** The <br> that ended the line, if any — dropped once the line is its own block. */
	lineBreak: Node | null;
}

function hasContent(nodes: Node[]): boolean {
	return nodes.some((n) => (n.textContent ?? "").trim().length > 0);
}

/**
 * Split a container's inline content into the source's lines. Lines end at a
 * <br> (the default) or at a newline inside a text node (with Obsidian's
 * strict line breaks on, where markdown renders the newline as a space).
 */
function splitLines(container: HTMLElement): RenderedLine[] {
	const lines: RenderedLine[] = [];
	let current: Node[] = [];
	const endLine = (lineBreak: Node | null) => {
		lines.push({ nodes: current, lineBreak });
		current = [];
	};

	for (const node of Array.from(container.childNodes)) {
		if (node.nodeType === Node.ELEMENT_NODE) {
			const tag = (node as Element).tagName;
			if (BLOCK_TAGS.has(tag)) break;
			if (tag === "BR") {
				endLine(node);
				continue;
			}
		}
		if (node.nodeType === Node.TEXT_NODE) {
			let text = node as Text;
			for (let at = text.data.indexOf("\n"); at !== -1; at = text.data.indexOf("\n")) {
				const rest = text.splitText(at + 1);
				current.push(text);
				// The newline right after a <br> is the same line break, not a second one
				if (hasContent(current)) endLine(null);
				text = rest;
			}
			current.push(text);
			continue;
		}
		current.push(node);
	}
	if (current.length > 0) endLine(null);
	return lines;
}

/** Wrap the item's number in a styled span, when it starts the line's first text node. */
function styleNumber(line: RenderedLine, parsed: ParsedDecimal): void {
	const first = line.nodes.find((n) => (n.textContent ?? "").trim().length > 0);
	if (!first || first.nodeType !== Node.TEXT_NODE) return;

	const text = first as Text;
	const start = text.data.length - text.data.trimStart().length;
	if (!text.data.startsWith(parsed.rawNumber, start)) return;

	const number = start > 0 ? text.splitText(start) : text;
	number.splitText(parsed.rawNumber.length);
	const span = number.ownerDocument.createElement("span");
	span.className = "decimator-number";
	number.replaceWith(span);
	span.appendChild(number);
}

/** Re-lay out one paragraph or list item. Leaves it untouched if it holds no decimal items. */
function renderContainer(container: HTMLElement, settings: DecimatorSettings): void {
	const lines = splitLines(container);
	const items = lines.map((line) =>
		parseDecimalNumber(line.nodes.map((n) => n.textContent ?? "").join("").trim(), settings)
	);

	const depths = items.filter((p): p is ParsedDecimal => p !== null).map((p) => p.segments.length);
	if (depths.length === 0) return;
	// The shallowest item sits flush with its container's text
	const base = Math.min(...depths);

	lines.forEach((line, i) => {
		const parsed = items[i];
		line.lineBreak?.parentNode?.removeChild(line.lineBreak);
		if (line.nodes.length === 0) return;

		const wrapper = container.ownerDocument.createElement("span");
		wrapper.className = "decimator-line";
		container.insertBefore(wrapper, line.nodes[0]);
		for (const node of line.nodes) wrapper.appendChild(node);

		if (!parsed) return;
		wrapper.classList.add("decimator-item");
		const indent = (parsed.segments.length - base) * settings.indentSize;
		wrapper.style.setProperty("--decimator-indent", `${indent}ch`);
		if (settings.styleNumbers) styleNumber(line, parsed);
	});
}

/** Render every decimal list inside `el` (a section of reading view). */
export function renderDecimalLists(el: HTMLElement, settings: DecimatorSettings): void {
	const containers = Array.from(el.querySelectorAll<HTMLElement>("p, li"));
	if (el.matches("p, li")) containers.push(el);
	for (const container of containers) {
		if (container.closest("pre, code")) continue;
		if (container.querySelector(".decimator-line")) continue;
		renderContainer(container, settings);
	}
}
