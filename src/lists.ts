/**
 * Pure list logic for Decimator: parsing, numbering, and the edits behind
 * Enter / Tab / Shift-Tab. Everything here works on an EditorState (or plain
 * lines) and returns changes, so it can be tested without Obsidian.
 */

import { ChangeSet, EditorState, Text, TransactionSpec } from "@codemirror/state";

// ─────────────────────────────────────────────────────────────────────
// SETTINGS
// ─────────────────────────────────────────────────────────────────────

export interface DecimatorSettings {
	/** Master toggle — allows quick enable/disable without uninstalling. */
	enabled: boolean;

	/** Indent width in spaces per decimal level. */
	indentSize: number;

	/** Whether to auto-number the next line when pressing Enter on a decimal list item. */
	autoNumberOnEnter: boolean;

	/** Whether to auto-adjust indentation when typing decimal numbers. */
	autoIndent: boolean;

	/** Write numbers with a trailing period: "1.1." instead of "1.1". */
	trailingPeriod: boolean;

	/**
	 * Treat single top-level numbers ("1", "1.") as list items one level above
	 * "1.1". When enabled, any unindented line starting with a bare number is a
	 * list item — including top-level markdown ordered lists.
	 */
	topLevelNumbers: boolean;

	/** Color decimal numbers like Obsidian's list markers, so "1.1" matches "1.". */
	styleNumbers: boolean;

	/**
	 * Accept an uppercase letter root before the number ("A1.2.3"), for index
	 * notes. The letters are carried through unchanged; a different root is a
	 * separate list.
	 */
	letterRoots: boolean;

	/**
	 * Number given to the first item of a new sub-level: "1" (1.1), "0" (1.0),
	 * or "auto" to copy the list being edited (0 if that group already starts
	 * at 0, else 1).
	 */
	subLevelStart: "1" | "0" | "auto";

	/** Indent and color decimal lists in reading view, where they'd otherwise render flat. */
	renderReadingView: boolean;
}

export const DEFAULT_SETTINGS: DecimatorSettings = {
	enabled: true,
	indentSize: 4,
	autoNumberOnEnter: true,
	autoIndent: true,
	trailingPeriod: false,
	topLevelNumbers: false,
	styleNumbers: true,
	letterRoots: false,
	subLevelStart: "1",
	renderReadingView: true,
};

// ─────────────────────────────────────────────────────────────────────
// DECIMAL NUMBER PARSING UTILITIES
// ─────────────────────────────────────────────────────────────────────

/**
 * Regex: optional leading whitespace, an optional uppercase letter root, then
 * dot-separated numbers with an optional trailing period, then a space (or end
 * of line). How many numbers are required depends on the settings (see parseDecimalNumber).
 */
const DECIMAL_RE = /^(\s*)([A-Z]*)(\d+(?:\.\d+)*\.?)(\s.*)?$/;

export interface ParsedDecimal {
	/** Letter root ("A" in "A1.2.3"), or "" for a plain number. */
	prefix: string;
	segments: number[];
	textAfter: string;
	leadingWhitespace: string;
	/** The number exactly as it appears in the line, including any trailing period. */
	rawNumber: string;
}

/**
 * Parse a line of text to extract a decimal list number, or return null.
 * Single numbers ("1", "A1") only count with top-level numbers on, and only
 * flush left: indented ones ("   1. sub") are nested markdown lists, not
 * Decimator items. Letter roots only count with letter roots on.
 */
export function parseDecimalNumber(lineText: string, settings: DecimatorSettings): ParsedDecimal | null {
	const m = lineText.match(DECIMAL_RE);
	if (!m) return null;
	const [, leadingWhitespace, prefix, number, textAfter] = m;
	if (prefix && !settings.letterRoots) return null;

	const segments = number.replace(/\.$/, "").split(".").map(Number);
	if (segments.length === 1 && (!settings.topLevelNumbers || leadingWhitespace.length > 0)) return null;

	return {
		leadingWhitespace,
		prefix,
		rawNumber: prefix + number,
		segments,
		textAfter: textAfter ?? "",
	};
}

/**
 * Parse a line as an item in the same list as one with letter root `prefix`.
 * An item with a different root ends the list, just like non-list text.
 */
function parseInList(lineText: string, prefix: string, settings: DecimatorSettings): ParsedDecimal | null {
	const parsed = parseDecimalNumber(lineText, settings);
	return parsed && parsed.prefix === prefix ? parsed : null;
}

/** Format segments back into a decimal string, e.g. [1, 2, 3] → "1.2.3" (or "A1.2.3." with a root and trailing period). */
function formatDecimalNumber(segments: number[], trailingPeriod: boolean, prefix: string): string {
	return prefix + segments.join(".") + (trailingPeriod ? "." : "");
}

/** Fewest segments a managed item can have: "1" with top-level numbers, else "1.1". */
function minSegments(settings: DecimatorSettings): number {
	return settings.topLevelNumbers ? 1 : 2;
}

/** Increment the last segment: [1,2,3] → [1,2,4] */
function nextSibling(segments: number[]): number[] {
	const result = [...segments];
	result[result.length - 1]++;
	return result;
}

/**
 * First number of a new group of children: fixed at 0 or 1 by the sub-level
 * start setting, or with "auto" taken from the list — groups that start at 0
 * ("1.0, 1.1, …") keep doing so (`firstSegment` is the group's current first
 * number); everything else starts at 1.
 */
function startIndex(firstSegment: number, settings: DecimatorSettings): number {
	if (settings.subLevelStart === "auto") return firstSegment === 0 ? 0 : 1;
	return Number(settings.subLevelStart);
}

function sameSegments(a: number[], b: number[]): boolean {
	return a.length === b.length && a.every((v, i) => v === b[i]);
}

/**
 * Indentation for an item, relative to its list block's flush-left level
 * (`base` segments — see blockBase). A block starting at "1.1" sits flush left
 * even when top-level numbers are on: a block whose first line is indented
 * 4+ spaces would render as a markdown code block.
 */
function indentForSegments(segments: number[], base: number, settings: DecimatorSettings): string {
	return " ".repeat(Math.max(0, segments.length - base) * settings.indentSize);
}

/**
 * Whether to write a trailing period. Bare top-level numbers renumbered from
 * an existing bare number keep the style they were typed in, since "1." is a
 * markdown list item and "1" is not; everything else follows the setting.
 */
function usePeriod(segments: number[], settings: DecimatorSettings, source: ParsedDecimal): boolean {
	if (segments.length === 1 && source.segments.length === 1) return source.rawNumber.endsWith(".");
	return settings.trailingPeriod;
}

/** Format `segments` with `source`'s letter root and (for bare numbers) period style. */
function formatLike(segments: number[], source: ParsedDecimal, settings: DecimatorSettings): string {
	return formatDecimalNumber(segments, usePeriod(segments, settings, source), source.prefix);
}

/** Rebuild `source`'s line with a new number and canonical indentation. */
function buildLine(segments: number[], base: number, source: ParsedDecimal, settings: DecimatorSettings): string {
	return indentForSegments(segments, base, settings)
		+ formatLike(segments, source, settings)
		+ source.textAfter;
}

/**
 * The number that follows `counters` for an item with `len` segments, walking
 * a list top to bottom: one level deeper starts a new group (at 0 or 1, see
 * startIndex), the same or a shallower level increments.
 */
function advance(counters: number[], len: number, firstSegment: number, settings: DecimatorSettings): number[] {
	if (len > counters.length) return [...counters, startIndex(firstSegment, settings)];
	const next = counters.slice(0, len);
	next[len - 1]++;
	return next;
}

// ─────────────────────────────────────────────────────────────────────
// STRUCTURE QUERIES
// ─────────────────────────────────────────────────────────────────────

interface ListLine {
	number: number;
	parsed: ParsedDecimal;
}

/**
 * Walk backward from `lineNo` through the items in scope of `item`'s parent:
 * blank lines are skipped, and the walk stops at non-list text, another
 * list's item, or an item shallower than `len` segments. Yields each item found.
 */
function* itemsAbove(doc: Text, lineNo: number, item: ParsedDecimal, len: number, settings: DecimatorSettings): Generator<ListLine> {
	for (let i = lineNo - 1; i >= 1; i--) {
		const text = doc.line(i).text;
		if (text.trim().length === 0) continue;
		const parsed = parseInList(text, item.prefix, settings);
		if (!parsed || parsed.segments.length < len) return;
		yield { number: i, parsed };
	}
}

/**
 * The nearest earlier sibling of an item with `len` segments, and that
 * sibling's last child (if any) — the items Tab nests under.
 */
function findPreviousSibling(
	doc: Text,
	lineNo: number,
	item: ParsedDecimal,
	settings: DecimatorSettings
): { sibling: ParsedDecimal; lastChild: ParsedDecimal | null } | null {
	const len = item.segments.length;
	let lastChild: ParsedDecimal | null = null;
	for (const { parsed } of itemsAbove(doc, lineNo, item, len, settings)) {
		const l = parsed.segments.length;
		if (l === len) return { sibling: parsed, lastChild };
		// Scanning upward, the first child-level item seen is the sibling's last child
		if (l === len + 1 && !lastChild) lastChild = parsed;
	}
	return null;
}

/** The nearest earlier item one level shallower than `item` — its parent. */
function findParent(doc: Text, lineNo: number, item: ParsedDecimal, settings: DecimatorSettings): ParsedDecimal | null {
	const len = item.segments.length;
	for (const { parsed } of itemsAbove(doc, lineNo, item, len - 1, settings)) {
		if (parsed.segments.length === len - 1) return parsed;
	}
	return null;
}

/** Last segment of the first item in this item's sibling group (decides 0- vs 1-based groups). */
function groupFirstSegment(doc: Text, lineNo: number, parsed: ParsedDecimal, settings: DecimatorSettings): number {
	const len = parsed.segments.length;
	let first = parsed.segments[len - 1];
	for (const item of itemsAbove(doc, lineNo, parsed, len, settings)) {
		if (item.parsed.segments.length === len) first = item.parsed.segments[len - 1];
	}
	return first;
}

/** Last line of an item's subtree (its deeper descendants), or the item's own line if it has none. */
function subtreeEnd(doc: Text, lineNo: number, item: ParsedDecimal, settings: DecimatorSettings): number {
	let end = lineNo;
	for (let i = lineNo + 1; i <= doc.lines; i++) {
		const text = doc.line(i).text;
		if (text.trim().length === 0) continue;
		const parsed = parseInList(text, item.prefix, settings);
		if (!parsed || parsed.segments.length <= item.segments.length) break;
		end = i;
	}
	return end;
}

/** The first item after `lineNo` in `item`'s list, skipping blank lines; null if the list ends. */
function nextItem(doc: Text, lineNo: number, item: ParsedDecimal, settings: DecimatorSettings): ParsedDecimal | null {
	for (let i = lineNo + 1; i <= doc.lines; i++) {
		const text = doc.line(i).text;
		if (text.trim().length === 0) continue;
		return parseInList(text, item.prefix, settings);
	}
	return null;
}

/**
 * Segment count of the first item in the list block containing `lineNo` —
 * the block's flush-left level. A block is items with the same letter root,
 * separated only by blank lines. `ownLen` is the line's own segment count,
 * used when it starts the block.
 */
function blockBase(doc: Text, lineNo: number, item: ParsedDecimal, ownLen: number, settings: DecimatorSettings): number {
	let base = ownLen;
	for (let i = lineNo - 1; i >= 1; i--) {
		const text = doc.line(i).text;
		if (text.trim().length === 0) continue;
		const parsed = parseInList(text, item.prefix, settings);
		if (!parsed) break;
		base = parsed.segments.length;
	}
	return base;
}

/** Correct indentation for the item on `lineNo` (used by auto-indent as you type). */
export function indentForLine(doc: Text, lineNo: number, parsed: ParsedDecimal, settings: DecimatorSettings): string {
	return indentForSegments(parsed.segments, blockBase(doc, lineNo, parsed, parsed.segments.length, settings), settings);
}

// ─────────────────────────────────────────────────────────────────────
// RENUMBERING
// ─────────────────────────────────────────────────────────────────────

type Change = { from: number; to: number; insert: string };

/**
 * Renumber the items after `afterLine` so they follow on from an edited item
 * now numbered `start`. Lines up to `movedEnd` are the edited item's subtree,
 * which moved `delta` levels along with it.
 *
 * Only the region the edit disturbed is touched: renumbering stops at the
 * first item at or above the edited level (`floor` segments) that either
 * already has the right number, or belongs to a different parent (e.g. a
 * "2.1" group following "1.x" items), or at another list (a different letter
 * root). Items past that point keep whatever numbers the user gave them.
 */
function renumberAfter(
	doc: Text,
	afterLine: number,
	item: ParsedDecimal,
	start: number[],
	movedEnd: number,
	delta: number,
	floor: number,
	base: number,
	settings: DecimatorSettings
): Change[] {
	const changes: Change[] = [];
	let counters = start;

	for (let i = afterLine + 1; i <= doc.lines; i++) {
		const line = doc.line(i);
		if (line.text.trim().length === 0) continue; // blank lines don't end the list
		const p = parseInList(line.text, item.prefix, settings);
		if (!p) break;

		const moved = i <= movedEnd;
		const len = p.segments.length + (moved ? delta : 0);
		const atOrAboveEdit = !moved && len <= floor;

		if (atOrAboveEdit && !sameSegments(p.segments.slice(0, len - 1), counters.slice(0, len - 1))) break;
		const next = advance(counters, len, p.segments[p.segments.length - 1], settings);
		if (atOrAboveEdit && sameSegments(next, p.segments)) break;

		counters = next;
		const newText = buildLine(next, base, p, settings);
		if (newText !== line.text) changes.push({ from: line.from, to: line.to, insert: newText });
	}
	return changes;
}

/**
 * Replace the item on `line` with one numbered `target`, carry its subtree
 * `delta` levels with it, and renumber whatever follows. Keeps the cursor at
 * the same offset into the item's text.
 */
function moveItem(
	state: EditorState,
	lineNo: number,
	parsed: ParsedDecimal,
	target: number[],
	delta: number,
	settings: DecimatorSettings
): TransactionSpec {
	const doc = state.doc;
	const line = doc.line(lineNo);
	const len = parsed.segments.length;
	const base = blockBase(doc, lineNo, parsed, target.length, settings);
	const newLine = buildLine(target, base, parsed, settings);

	const oldNumberEnd = line.from + parsed.leadingWhitespace.length + parsed.rawNumber.length;
	const newNumberEnd = line.from + newLine.length - parsed.textAfter.length;
	const head = state.selection.main.head;
	const newCursor = Math.max(newNumberEnd, newNumberEnd + head - oldNumberEnd);

	return {
		changes: [
			{ from: line.from, to: line.to, insert: newLine },
			...renumberAfter(
				doc, lineNo, parsed, target,
				subtreeEnd(doc, lineNo, parsed, settings), delta,
				Math.min(len, len + delta), base, settings
			),
		],
		selection: { anchor: Math.min(newCursor, line.from + newLine.length) },
	};
}

// ─────────────────────────────────────────────────────────────────────
// KEY ACTIONS
// ─────────────────────────────────────────────────────────────────────
// Each returns null when the cursor isn't on a decimal item (let the key fall
// through to Obsidian), or the transaction to dispatch. An empty spec means
// "handled, nothing to change".

/**
 * Enter: insert the next sibling (1.2 → 1.3) and renumber the items below.
 * On an item that already has children, the new line becomes its first child
 * instead, so existing children stay with their parent. On an empty item,
 * clear the number to exit the list. With the cursor before the item's text,
 * the key falls through.
 */
export function enterSpec(state: EditorState, settings: DecimatorSettings): TransactionSpec | null {
	const sel = state.selection.main;
	if (!sel.empty) return null;

	const doc = state.doc;
	const lineObj = doc.lineAt(sel.head);
	const parsed = parseDecimalNumber(lineObj.text, settings);
	if (!parsed) return null;

	if (parsed.textAfter.trim().length === 0) {
		return { changes: { from: lineObj.from, to: lineObj.to, insert: "" } };
	}

	// Cursor in the indentation or the number itself: splitting there would
	// leave a mangled number behind, so let Obsidian insert a plain newline.
	const textStart = lineObj.from + parsed.leadingWhitespace.length + parsed.rawNumber.length + 1;
	if (sel.head < textStart) return null;

	const len = parsed.segments.length;
	const child = nextItem(doc, lineObj.number, parsed, settings);
	const hasChildren = child !== null && child.segments.length > len;

	const target = hasChildren
		? [...parsed.segments, startIndex(child.segments[child.segments.length - 1], settings)]
		: nextSibling(parsed.segments);
	const indent = hasChildren
		? parsed.leadingWhitespace + " ".repeat(settings.indentSize)
		: parsed.leadingWhitespace;
	const newLineText = "\n" + indent + formatLike(target, parsed, settings) + " ";

	return {
		changes: [
			{ from: sel.head, insert: newLineText },
			...renumberAfter(
				doc, lineObj.number, parsed, target, lineObj.number, 0, target.length,
				blockBase(doc, lineObj.number, parsed, len, settings), settings
			),
		],
		selection: { anchor: sel.head + newLineText.length },
	};
}

/**
 * Tab: nest the item (and its subtree) under its previous sibling, as that
 * sibling's next child — 1.0.3 under 1.0.2 becomes 1.0.2.1, or 1.0.2.4 if
 * 1.0.2 already has three children. Following siblings shift up to close the
 * gap. The first item in a group has nothing to nest under and stays put.
 */
function indentItem(state: EditorState, settings: DecimatorSettings): TransactionSpec | null {
	const doc = state.doc;
	const lineObj = doc.lineAt(state.selection.main.head);
	const parsed = parseDecimalNumber(lineObj.text, settings);
	if (!parsed) return null;

	const prev = findPreviousSibling(doc, lineObj.number, parsed, settings);
	if (!prev) return {};

	const target = prev.lastChild
		? nextSibling(prev.lastChild.segments)
		: [...prev.sibling.segments, startIndex(groupFirstSegment(doc, lineObj.number, parsed, settings), settings)];

	return moveItem(state, lineObj.number, parsed, target, 1, settings);
}

/**
 * Shift-Tab: lift the item (and its subtree) out to become its parent's next
 * sibling — 1.2.3 becomes 1.3. Items that followed it under the old parent
 * now sit below it, so they become its children; later items at the parent's
 * level shift down (old 1.3 → 1.4).
 */
function outdentItem(state: EditorState, settings: DecimatorSettings): TransactionSpec | null {
	const doc = state.doc;
	const lineObj = doc.lineAt(state.selection.main.head);
	const parsed = parseDecimalNumber(lineObj.text, settings);
	if (!parsed) return null;

	const len = parsed.segments.length;
	if (len <= minSegments(settings)) return null;

	const parent = findParent(doc, lineObj.number, parsed, settings);
	const target = nextSibling(parent ? parent.segments : parsed.segments.slice(0, -1));

	return moveItem(state, lineObj.number, parsed, target, -1, settings);
}

type ItemAction = (state: EditorState, settings: DecimatorSettings) => TransactionSpec | null;

/**
 * Run a single-item action over a multi-line selection: the selected items
 * move as a group, each keeping its own subtree. Only the shallowest selected
 * items are moved directly — deeper ones are their children and follow along.
 * The action is applied to one item after another, top to bottom, so each
 * sees the numbering the previous one left behind. If the first item can't
 * move, nothing does (rather than the rest forming a staircase under it).
 */
function overSelection(state: EditorState, settings: DecimatorSettings, action: ItemAction): TransactionSpec | null {
	const sel = state.selection.main;
	const doc = state.doc;
	const first = doc.lineAt(sel.from).number;
	let last = doc.lineAt(sel.to).number;
	// A selection ending at the start of a line doesn't include that line
	if (last > first && sel.to === doc.line(last).from) last--;
	if (first === last) {
		if (doc.lineAt(sel.head).number === first) return action(state, settings);
		return action(state.update({ selection: { anchor: doc.line(first).to } }).state, settings);
	}

	const items: { number: number; depth: number }[] = [];
	for (let i = first; i <= last; i++) {
		const parsed = parseDecimalNumber(doc.line(i).text, settings);
		if (parsed) items.push({ number: i, depth: parsed.segments.length });
	}
	if (items.length === 0) return null;
	const top = Math.min(...items.map((item) => item.depth));

	let current = state;
	let changes: ChangeSet | null = null;
	for (const item of items) {
		if (item.depth !== top) continue;
		// Tab and Shift-Tab rewrite lines in place, so line numbers hold throughout
		const onItem = current.update({ selection: { anchor: current.doc.line(item.number).to } }).state;
		const spec = action(onItem, settings);
		if (!spec?.changes) {
			if (changes) continue;
			return spec;
		}
		const tr = onItem.update({ changes: spec.changes });
		changes = changes ? changes.compose(tr.changes) : tr.changes;
		current = tr.state;
	}
	if (!changes) return {};

	return {
		changes,
		selection: { anchor: current.doc.line(first).from, head: current.doc.line(last).to },
	};
}

/** Tab: nest the item under the cursor, or every selected item, one level deeper. See indentItem. */
export function indentSpec(state: EditorState, settings: DecimatorSettings): TransactionSpec | null {
	return overSelection(state, settings, indentItem);
}

/** Shift-Tab: lift the item under the cursor, or every selected item, one level out. See outdentItem. */
export function outdentSpec(state: EditorState, settings: DecimatorSettings): TransactionSpec | null {
	return overSelection(state, settings, outdentItem);
}

// ─────────────────────────────────────────────────────────────────────
// MOVING ITEMS
// ─────────────────────────────────────────────────────────────────────

interface Block {
	first: number;
	last: number;
	parsed: ParsedDecimal;
}

/** The item on `lineNo` together with its subtree. */
function blockAt(doc: Text, lineNo: number, parsed: ParsedDecimal, settings: DecimatorSettings): Block {
	return { first: lineNo, last: subtreeEnd(doc, lineNo, parsed, settings), parsed };
}

/** The sibling directly before (`dir` -1) or after (`dir` 1) a block, with its subtree; null if there is none. */
function adjacentSibling(doc: Text, block: Block, dir: -1 | 1, settings: DecimatorSettings): Block | null {
	const len = block.parsed.segments.length;
	if (dir === -1) {
		for (const { number, parsed } of itemsAbove(doc, block.first, block.parsed, len, settings)) {
			if (parsed.segments.length === len) return blockAt(doc, number, parsed, settings);
		}
		return null;
	}
	for (let i = block.last + 1; i <= doc.lines; i++) {
		const text = doc.line(i).text;
		if (text.trim().length === 0) continue;
		const parsed = parseInList(text, block.parsed.prefix, settings);
		const isSibling = parsed !== null && parsed.segments.length === len
			&& sameSegments(parsed.segments.slice(0, -1), block.parsed.segments.slice(0, -1));
		return isSibling ? blockAt(doc, i, parsed, settings) : null;
	}
	return null;
}

/** A block's lines, renumbered so its item takes `position` among its siblings. Its subtree follows. */
function renumberBlock(doc: Text, block: Block, position: number, settings: DecimatorSettings): string[] {
	const at = block.parsed.segments.length - 1;
	const out: string[] = [];
	for (let i = block.first; i <= block.last; i++) {
		const text = doc.line(i).text;
		const parsed = parseInList(text, block.parsed.prefix, settings);
		if (!parsed) {
			out.push(text);
			continue;
		}
		const segments = [...parsed.segments];
		segments[at] = position;
		out.push(parsed.leadingWhitespace + formatLike(segments, parsed, settings) + parsed.textAfter);
	}
	return out;
}

/**
 * Alt-Up / Alt-Down: swap the item (and its subtree) with the sibling above or
 * below it (and that sibling's subtree). The two trade numbers, so the list
 * stays in sequence and nothing changes depth. With no sibling on that side,
 * nothing happens.
 */
export function moveSpec(state: EditorState, settings: DecimatorSettings, dir: -1 | 1): TransactionSpec | null {
	const doc = state.doc;
	const head = state.selection.main.head;
	const lineObj = doc.lineAt(head);
	const parsed = parseDecimalNumber(lineObj.text, settings);
	if (!parsed) return null;

	const moving = blockAt(doc, lineObj.number, parsed, settings);
	const other = adjacentSibling(doc, moving, dir, settings);
	if (!other) return {};

	const [upper, lower] = dir === 1 ? [moving, other] : [other, moving];
	const at = parsed.segments.length - 1;
	// The lower block moves up and takes the upper one's number, and vice versa
	const newUpper = renumberBlock(doc, lower, upper.parsed.segments[at], settings);
	const newLower = renumberBlock(doc, upper, lower.parsed.segments[at], settings);
	const between: string[] = [];
	for (let i = upper.last + 1; i < lower.first; i++) between.push(doc.line(i).text);

	// Keep the cursor where it was in the moved item's text
	const movedLine = (dir === 1 ? newLower : newUpper)[0];
	const linesBefore = dir === 1 ? [...newUpper, ...between] : [];
	const from = doc.line(upper.first).from;
	const movedFrom = from + linesBefore.reduce((n, l) => n + l.length + 1, 0);
	const oldNumberEnd = lineObj.from + parsed.leadingWhitespace.length + parsed.rawNumber.length;
	const newNumberEnd = movedFrom + movedLine.length - parsed.textAfter.length;

	return {
		changes: {
			from,
			to: doc.line(lower.last).to,
			insert: [...newUpper, ...between, ...newLower].join("\n"),
		},
		selection: { anchor: Math.max(movedFrom, newNumberEnd + head - oldNumberEnd) },
	};
}

// ─────────────────────────────────────────────────────────────────────
// WHOLE-FILE RENUMBER
// ─────────────────────────────────────────────────────────────────────

/**
 * Renumber and re-indent every decimal list in `lines`. Returns the lines that
 * change, by index.
 *
 * Lists are grouped into blocks: non-list text ends a block; blank lines don't.
 * The first item of a block sits flush left and sets the block's indentation
 * levels (see indentForSegments). It also anchors the numbering (a block starting at 2.1
 * stays 2.x), as does an item that switches to a different top-level number
 * without top-level numbers enabled ("2.1" after "1.3"). A different letter
 * root ("B1.1" after "A1.3") starts a new block. Everything else is
 * renumbered sequentially, one level deeper at a time; sub-levels start at 0
 * or 1 per the sub-level start setting.
 */
export function renumberLines(lines: string[], settings: DecimatorSettings): { index: number; text: string }[] {
	const result: { index: number; text: string }[] = [];
	let counters: number[] | null = null;
	let base = 0;
	let prefix = "";

	lines.forEach((lineText, i) => {
		if (lineText.trim().length === 0) return;

		const parsed = parseDecimalNumber(lineText, settings);
		if (!parsed) {
			counters = null;
			return;
		}
		if (parsed.prefix !== prefix) counters = null;
		prefix = parsed.prefix;

		const segs = parsed.segments;
		const newTopGroup = !settings.topLevelNumbers && counters !== null
			&& segs.length === 2 && segs[0] !== counters[0];

		if (counters === null) base = segs.length;
		counters = counters === null || newTopGroup
			? [...segs]
			: advance(counters, segs.length, segs[segs.length - 1], settings);

		const newLine = buildLine(counters, base, parsed, settings);
		if (newLine !== lineText) result.push({ index: i, text: newLine });
	});
	return result;
}

// ─────────────────────────────────────────────────────────────────────
// CONVERT MARKDOWN LISTS
// ─────────────────────────────────────────────────────────────────────

/** A markdown list item: indentation, a bullet ("-", "*", "+") or number ("1.", "1)"), then its text. */
const MARKDOWN_ITEM_RE = /^(\s*)(?:[-*+]|\d+[.)])\s+(.*)$/;

/** "* * *" and "- - -" are horizontal rules, not bullets. */
const RULE_RE = /^\s*([-*_])(\s*\1){2,}\s*$/;

/** Whether `lineText` is a markdown list item the convert command would turn into a decimal item. */
export function isMarkdownItem(lineText: string): boolean {
	return MARKDOWN_ITEM_RE.test(lineText) && !RULE_RE.test(lineText);
}

/** Width of leading whitespace in columns, counting a tab as four. */
function indentWidth(whitespace: string): number {
	let width = 0;
	for (const ch of whitespace) width += ch === "\t" ? 4 : 1;
	return width;
}

/**
 * Turn the markdown list items in `lines` (bulleted or numbered) into decimal
 * items. Returns the lines that change, by index.
 *
 * An item's level comes from its indentation: deeper than the item above is
 * one level down, whatever the indent width. Numbers count up from 1 at the
 * top level ("1", "2" with top-level numbers on, otherwise "1.1", "1.2") and
 * from the sub-level start setting below it. Lines that aren't list items are
 * left as they are and don't interrupt the count.
 */
export function convertToDecimal(lines: string[], settings: DecimatorSettings): { index: number; text: string }[] {
	const result: { index: number; text: string }[] = [];
	const root = settings.topLevelNumbers ? [] : [1];
	const subStart = settings.subLevelStart === "0" ? 0 : 1;
	/** Indent width of each open level, outermost first. */
	const widths: number[] = [];
	/** Next number to hand out at each open level. */
	const next: number[] = [];

	lines.forEach((lineText, index) => {
		const m = lineText.match(MARKDOWN_ITEM_RE);
		if (!m || RULE_RE.test(lineText)) return;
		const [, whitespace, text] = m;
		const width = indentWidth(whitespace);

		// Back out to an outer level only once the indent reaches it; a ragged
		// indent in between stays at the current level.
		while (widths.length > 1 && width <= widths[widths.length - 2]) {
			widths.pop();
			next.pop();
		}
		if (widths.length === 0 || width > widths[widths.length - 1]) {
			widths.push(width);
			next.push(widths.length === 1 ? 1 : subStart);
		}

		const segments = [...root, ...next.slice(0, -1).map((n) => n - 1), next[next.length - 1]];
		next[next.length - 1]++;

		const converted = " ".repeat((widths.length - 1) * settings.indentSize)
			+ formatDecimalNumber(segments, settings.trailingPeriod, "")
			+ " " + text;
		if (converted !== lineText) result.push({ index, text: converted });
	});
	return result;
}
