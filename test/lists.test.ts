/**
 * Headless tests for the list logic. Documents are written with "|" marking
 * the cursor; each key action is applied to a real CodeMirror EditorState.
 *
 * Run with: npm test
 */

import assert from "node:assert/strict";
import { EditorState, TransactionSpec } from "@codemirror/state";
import {
	DecimatorSettings,
	DEFAULT_SETTINGS,
	enterSpec,
	indentSpec,
	outdentSpec,
	moveSpec,
	renumberLines,
	convertToDecimal,
} from "../src/lists";

type Key = "Enter" | "Tab" | "Shift-Tab" | "Alt-Up" | "Alt-Down";

const ACTIONS: Record<Key, (s: EditorState, settings: DecimatorSettings) => TransactionSpec | null> = {
	"Enter": enterSpec,
	"Tab": indentSpec,
	"Shift-Tab": outdentSpec,
	"Alt-Up": (s, settings) => moveSpec(s, settings, -1),
	"Alt-Down": (s, settings) => moveSpec(s, settings, 1),
};

/**
 * Apply keys in order; a key nothing handles is recorded as "<passthrough>".
 * A second "|" in the document makes a selection, shown the same way in the result.
 */
function press(doc: string, keys: Key[], overrides: Partial<DecimatorSettings> = {}): string {
	const settings = { ...DEFAULT_SETTINGS, ...overrides };
	const anchor = doc.indexOf("|");
	const second = doc.indexOf("|", anchor + 1);
	const head = second === -1 ? anchor : second - 1;
	let state = EditorState.create({ doc: doc.replace(/\|/g, ""), selection: { anchor, head } });
	for (const key of keys) {
		const spec = ACTIONS[key](state, settings);
		if (spec === null) return "<passthrough>";
		state = state.update(spec).state;
	}
	const { from, to, empty } = state.selection.main;
	const text = state.doc.toString();
	if (empty) return text.slice(0, from) + "|" + text.slice(from);
	return text.slice(0, from) + "|" + text.slice(from, to) + "|" + text.slice(to);
}

const lines = (...l: string[]) => l.join("\n");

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

console.log("Enter");

test("inserts next sibling and renumbers following siblings and their children", () => {
	assert.equal(
		press(lines("1.1 a|", "1.2 b", "    1.2.1 c", "1.3 d"), ["Enter"]),
		lines("1.1 a", "1.2 |", "1.3 b", "    1.3.1 c", "1.4 d"),
	);
});

test("on an item with children, inserts its first child", () => {
	assert.equal(
		press(lines("1.1 a|", "    1.1.1 b", "1.2 c"), ["Enter"]),
		lines("1.1 a", "    1.1.1 |", "    1.1.2 b", "1.2 c"),
	);
});

test("on an empty item, clears it", () => {
	assert.equal(press(lines("1.1 a", "1.2 |"), ["Enter"]), lines("1.1 a", "|"));
});

test("with the cursor in the number or indentation, falls through", () => {
	assert.equal(press(lines("1.1 a", "|1.2 b"), ["Enter"]), "<passthrough>");
	assert.equal(press(lines("1.1 a", "1.|2 b"), ["Enter"]), "<passthrough>");
	assert.equal(press(lines("1.1 a", "1.2| b"), ["Enter"]), "<passthrough>");
	assert.equal(press(lines("1.1 a", "  |  1.1.1 b"), ["Enter"]), "<passthrough>");
});

test("mid-text, carries the rest of the line to the new item", () => {
	assert.equal(
		press(lines("1.1 a", "1.2 fo|o", "1.3 c"), ["Enter"]),
		lines("1.1 a", "1.2 fo", "1.3 |o", "1.4 c"),
	);
});

test("leaves a following 2.x group alone", () => {
	assert.equal(
		press(lines("1.1 a|", "1.2 b", "2.1 c"), ["Enter"]),
		lines("1.1 a", "1.2 |", "1.3 b", "2.1 c"),
	);
});

console.log("Tab");

test("1.0.2. → Enter → Tab gives 1.0.2.1. (the reported bug)", () => {
	assert.equal(
		press(lines("1.0. x", "    1.0.1. a", "    1.0.2. b|", "    1.0.3. c"), ["Enter", "Tab"], { trailingPeriod: true }),
		lines("1.0. x", "    1.0.1. a", "    1.0.2. b", "        1.0.2.1. |", "    1.0.3. c"),
	);
});

test("nests after the previous sibling's existing children", () => {
	assert.equal(
		press(lines("1.1 a", "    1.1.1 x", "    1.1.2 y", "1.2 b|", "1.3 c"), ["Tab"]),
		lines("1.1 a", "    1.1.1 x", "    1.1.2 y", "    1.1.3 b|", "1.2 c"),
	);
});

test("carries the item's children along and closes the gap after it", () => {
	assert.equal(
		press(lines("1.1 a", "1.2 b|", "    1.2.1 c", "1.3 d", "    1.3.1 e"), ["Tab"]),
		lines("1.1 a", "    1.1.1 b|", "        1.1.1.1 c", "1.2 d", "    1.2.1 e"),
	);
});

test("first item in a group stays put", () => {
	const doc = lines("1.1 a|", "1.2 b");
	assert.equal(press(doc, ["Tab"]), doc);
});

test("keeps the cursor in the same place in the text", () => {
	assert.equal(press(lines("1.1 a", "1.2 he|llo"), ["Tab"]), lines("1.1 a", "    1.1.1 he|llo"));
});

test("sub-level start auto: zero-based groups start children at 0", () => {
	assert.equal(
		press(lines("1. a", "1.0 b", "1.1 c|"), ["Tab"], { topLevelNumbers: true, subLevelStart: "auto" }),
		lines("1. a", "1.0 b", "        1.0.0 c|"),
	);
});

test("sub-level start 1 (default): new sub-levels start at 1 whatever the list does", () => {
	assert.equal(
		press(lines("1. a", "1.0 b", "1.1 c|"), ["Tab"], { topLevelNumbers: true }),
		lines("1. a", "1.0 b", "        1.0.1 c|"),
	);
	assert.equal(
		press(lines("0 a", "1 b", "2 c", "3 d|"), ["Tab"], { topLevelNumbers: true }),
		lines("0 a", "1 b", "2 c", "    2.1 d|"),
	);
});

test("sub-level start 0: new sub-levels start at 0 whatever the list does", () => {
	assert.equal(
		press(lines("1 a", "2 b", "3 c|"), ["Tab"], { topLevelNumbers: true, subLevelStart: "0" }),
		lines("1 a", "2 b", "    2.0 c|"),
	);
	assert.equal(
		press(lines("1.1 a", "1.2 b|", "    1.2.1 c"), ["Enter"], { subLevelStart: "0" }),
		lines("1.1 a", "1.2 b", "    1.2.0 |", "    1.2.1 c"),
	);
});

test("top-level: 1. → Enter → Tab gives 1.1", () => {
	assert.equal(
		press(lines("1. Intro|"), ["Enter", "Tab"], { topLevelNumbers: true }),
		lines("1. Intro", "    1.1 |"),
	);
});

test("top-level with trailing period: 1. → Enter → Tab gives 1.1. (not 2.1.)", () => {
	assert.equal(
		press(lines("1. Intro|"), ["Enter", "Tab"], { topLevelNumbers: true, trailingPeriod: true }),
		lines("1. Intro", "    1.1. |"),
	);
});

test("top-level: Enter on a markdown item keeps its period even with trailing period off", () => {
	assert.equal(
		press(lines("1. a|", "2. b"), ["Enter"], { topLevelNumbers: true }),
		lines("1. a", "2. |", "3. b"),
	);
});

test("top-level: indented markdown lists are not Decimator items", () => {
	assert.equal(press(lines("1. a", "   1. sub|"), ["Tab"], { topLevelNumbers: true }), "<passthrough>");
});

test("ignores bare numbers when top-level numbers is off", () => {
	assert.equal(press(lines("1. a", "2. b|"), ["Tab"]), "<passthrough>");
});

console.log("Shift-Tab");

test("becomes the parent's next sibling and shifts later items down", () => {
	assert.equal(
		press(lines("1.1 a", "    1.1.1 b|", "1.2 c", "    1.2.1 d"), ["Shift-Tab"]),
		lines("1.1 a", "1.2 b|", "1.3 c", "    1.3.1 d"),
	);
});

test("following siblings become the promoted item's children", () => {
	assert.equal(
		press(lines("1.1 a", "    1.1.1 b", "    1.1.2 c|", "        1.1.2.1 x", "    1.1.3 d", "1.2 e"), ["Shift-Tab"]),
		lines("1.1 a", "    1.1.1 b", "1.2 c|", "    1.2.1 x", "    1.2.2 d", "1.3 e"),
	);
});

test("Tab then Shift-Tab round-trips", () => {
	const doc = lines("1.1 a", "1.2 b|", "    1.2.1 c", "1.3 d");
	assert.equal(press(doc, ["Tab", "Shift-Tab"]), doc);
});

test("can't promote past the top level", () => {
	assert.equal(press(lines("1.1 a|"), ["Shift-Tab"]), "<passthrough>");
});

console.log("Letter roots");

const L = { letterRoots: true };

test("ignored unless the setting is on", () => {
	assert.equal(press(lines("A1.1 a|"), ["Enter"]), "<passthrough>");
});

test("Enter keeps the root and renumbers following items", () => {
	assert.equal(
		press(lines("A1.1 a|", "A1.2 b", "    A1.2.1 c"), ["Enter"], L),
		lines("A1.1 a", "A1.2 |", "A1.3 b", "    A1.3.1 c"),
	);
});

test("Enter → Tab nests under the previous sibling (A1.2.3 → A1.2.3.1)", () => {
	assert.equal(
		press(lines("A1.2 x", "    A1.2.3 a|", "    A1.2.4 b"), ["Enter", "Tab"], L),
		lines("A1.2 x", "    A1.2.3 a", "        A1.2.3.1 |", "    A1.2.4 b"),
	);
});

test("Shift-Tab keeps the root", () => {
	assert.equal(
		press(lines("A1.1 a", "    A1.1.1 b|", "A1.2 c"), ["Shift-Tab"], L),
		lines("A1.1 a", "A1.2 b|", "A1.3 c"),
	);
});

test("a different root is a separate list", () => {
	assert.equal(
		press(lines("A1.1 a|", "A1.2 b", "B1.1 c", "B1.2 d"), ["Enter"], L),
		lines("A1.1 a", "A1.2 |", "A1.3 b", "B1.1 c", "B1.2 d"),
	);
	assert.equal(press(lines("A1.1 a", "B1.1 b|"), ["Tab"], L), lines("A1.1 a", "B1.1 b|"));
});

test("with top-level numbers, A1 is the top level", () => {
	assert.equal(
		press(lines("A1 Index|"), ["Enter", "Tab"], { ...L, topLevelNumbers: true }),
		lines("A1 Index", "    A1.1 |"),
	);
});

test("lowercase prefixes (v1.2) are never list items", () => {
	assert.equal(press(lines("v1.2 released|"), ["Enter"], L), "<passthrough>");
});

console.log("Selections");

test("Tab nests every selected item under the item above, side by side", () => {
	assert.equal(
		press(lines("1.1 a", "|1.2 b", "    1.2.1 x", "1.3 c", "1.4 d|", "1.5 e"), ["Tab"]),
		lines("1.1 a", "|    1.1.1 b", "        1.1.1.1 x", "    1.1.2 c", "    1.1.3 d|", "1.2 e"),
	);
});

test("Shift-Tab lifts every selected item out, in order", () => {
	assert.equal(
		press(lines("1.1 a", "|    1.1.1 b", "    1.1.2 c", "    1.1.3 d|", "1.2 e"), ["Shift-Tab"]),
		lines("1.1 a", "|1.2 b", "1.3 c", "1.4 d|", "1.5 e"),
	);
});

test("Tab then Shift-Tab over a selection round-trips", () => {
	const doc = lines("1.1 a", "|1.2 b", "    1.2.1 x", "1.3 c|", "1.4 d");
	assert.equal(press(doc, ["Tab", "Shift-Tab"]), doc);
});

test("a selection whose first item can't nest stays put", () => {
	const doc = lines("|1.1 a", "1.2 b|", "1.3 c");
	assert.equal(press(doc, ["Tab"]), doc);
});

test("a selection ending at the start of a line leaves that line out", () => {
	assert.equal(
		press(lines("1.1 a", "|1.2 b", "|1.3 c"), ["Tab"]),
		lines("1.1 a", "    1.1.1 b|", "1.2 c"),
	);
});

test("a selection with no items falls through", () => {
	assert.equal(press(lines("|some text", "more text|"), ["Tab"]), "<passthrough>");
});

console.log("Move");

test("Alt-Down swaps the item and its subtree with the next sibling's", () => {
	assert.equal(
		press(lines("1.1 a|", "    1.1.1 x", "1.2 b", "    1.2.1 y", "    1.2.2 z", "1.3 c"), ["Alt-Down"]),
		lines("1.1 b", "    1.1.1 y", "    1.1.2 z", "1.2 a|", "    1.2.1 x", "1.3 c"),
	);
});

test("Alt-Up swaps with the previous sibling, and round-trips with Alt-Down", () => {
	const doc = lines("1.1 a", "    1.1.1 x", "1.2 b|", "    1.2.1 y", "1.3 c");
	assert.equal(
		press(doc, ["Alt-Up"]),
		lines("1.1 b|", "    1.1.1 y", "1.2 a", "    1.2.1 x", "1.3 c"),
	);
	assert.equal(press(doc, ["Alt-Up", "Alt-Down"]), doc);
});

test("moves within the parent only: no sibling on that side, nothing happens", () => {
	const doc = lines("1.1 a", "    1.1.1 x", "    1.1.2 y|", "1.2 b");
	assert.equal(press(doc, ["Alt-Down"]), doc);
	const top = lines("1.1 a|", "1.2 b");
	assert.equal(press(top, ["Alt-Up"]), top);
});

test("keeps the cursor in place when the number changes width, and blank lines where they were", () => {
	assert.equal(
		press(lines("1.9 a", "", "1.10 b|c"), ["Alt-Up"]),
		lines("1.9 b|c", "", "1.10 a"),
	);
});

test("leaves a following 2.x group and other text alone", () => {
	const doc = lines("1.1 a", "1.2 b|", "2.1 c");
	assert.equal(press(doc, ["Alt-Down"]), doc);
	assert.equal(press(lines("1.1 a|", "text"), ["Alt-Down"]), lines("1.1 a|", "text"));
	assert.equal(press(lines("just text|", "1.1 a"), ["Alt-Down"]), "<passthrough>");
});

console.log("Renumber file");

function renumber(doc: string, overrides: Partial<DecimatorSettings> = {}): string {
	const ls = doc.split("\n");
	for (const { index, text } of renumberLines(ls, { ...DEFAULT_SETTINGS, ...overrides })) ls[index] = text;
	return ls.join("\n");
}

test("closes gaps and fixes indentation", () => {
	assert.equal(
		renumber(lines("1.1 a", "1.2 b", "1.2.1 c", "1.4 d")),
		lines("1.1 a", "1.2 b", "    1.2.1 c", "1.3 d"),
	);
});

test("sub-level start auto: keeps 0-based groups 0-based", () => {
	assert.equal(
		renumber(lines("1 a", "1.0 b", "1.1 c", "1.3 d"), { topLevelNumbers: true, subLevelStart: "auto" }),
		lines("1 a", "    1.0 b", "    1.1 c", "    1.2 d"),
	);
});

test("sub-level start 1 / 0: sub-levels are renumbered from the chosen start", () => {
	assert.equal(
		renumber(lines("1 a", "1.0 b", "1.1 c", "1.3 d"), { topLevelNumbers: true }),
		lines("1 a", "    1.1 b", "    1.2 c", "    1.3 d"),
	);
	assert.equal(
		renumber(lines("1 a", "1.1 b", "1.2 c"), { topLevelNumbers: true, subLevelStart: "0" }),
		lines("1 a", "    1.0 b", "    1.1 c"),
	);
});

test("top-level: leaves markdown lists valid (periods kept, nested items untouched)", () => {
	const doc = lines("1. a", "2. b", "   1. nested", "   2. nested", "3. c");
	assert.equal(renumber(doc, { topLevelNumbers: true }), doc);
});

test("top-level: a block with no bare-number parent starts flush left (no code block)", () => {
	assert.equal(
		renumber(lines("## Sample", "", "    1.1. a", "    1.2. b", "        1.2.1. c"), { topLevelNumbers: true, trailingPeriod: true }),
		lines("## Sample", "", "1.1. a", "1.2. b", "    1.2.1. c"),
	);
});

test("top-level: Tab in a 1.1 block indents relative to the block", () => {
	assert.equal(
		press(lines("1.1 a", "1.2 b|"), ["Tab"], { topLevelNumbers: true }),
		lines("1.1 a", "    1.1.1 b|"),
	);
});

test("letter roots: renumbers each root as its own block", () => {
	assert.equal(
		renumber(lines("A1.1 a", "A1.3 b", "A1.3.1 c", "B2.1 d", "B2.5 e"), { letterRoots: true }),
		lines("A1.1 a", "A1.2 b", "    A1.2.1 c", "B2.1 d", "B2.2 e"),
	);
});

test("keeps separate 1.x and 2.x groups", () => {
	const doc = lines("1.1 a", "1.2 b", "2.1 c", "2.2 d");
	assert.equal(renumber(doc), doc);
});

console.log("Convert markdown lists");

function convert(doc: string, overrides: Partial<DecimatorSettings> = {}): string {
	const ls = doc.split("\n");
	for (const { index, text } of convertToDecimal(ls, { ...DEFAULT_SETTINGS, ...overrides })) ls[index] = text;
	return ls.join("\n");
}

test("bullets become decimal items, levels from indentation", () => {
	assert.equal(
		convert(lines("- a", "- b", "  - c", "  - d", "    - e", "- f")),
		lines("1.1 a", "1.2 b", "    1.2.1 c", "    1.2.2 d", "        1.2.2.1 e", "1.3 f"),
	);
});

test("tabs, other bullets, numbered lists and checkboxes", () => {
	assert.equal(
		convert(lines("* a", "\t+ b", "\t\t1. c", "\t\t2) d", "- [ ] e")),
		lines("1.1 a", "    1.1.1 b", "        1.1.1.1 c", "        1.1.1.2 d", "1.2 [ ] e"),
	);
});

test("top-level numbers: top items are 1, 2, …", () => {
	assert.equal(
		convert(lines("- a", "  - b", "- c"), { topLevelNumbers: true, trailingPeriod: true }),
		lines("1. a", "    1.1. b", "2. c"),
	);
});

test("follows the sub-level start and indent size settings", () => {
	assert.equal(
		convert(lines("- a", "  - b", "  - c", "- d"), { subLevelStart: "0", indentSize: 2 }),
		lines("1.1 a", "  1.1.0 b", "  1.1.1 c", "1.2 d"),
	);
});

test("coming back out to a ragged indent rejoins the nearest outer level", () => {
	assert.equal(
		convert(lines("- a", "    - b", "  - c", "- d")),
		lines("1.1 a", "    1.1.1 b", "    1.1.2 c", "1.2 d"),
	);
});

test("leaves other lines alone and keeps counting past them", () => {
	assert.equal(
		convert(lines("- a", "", "some text", "---", "* * *", "1.5 already decimal", "- b")),
		lines("1.1 a", "", "some text", "---", "* * *", "1.5 already decimal", "1.2 b"),
	);
});

test("an indented list starts flush left", () => {
	assert.equal(convert(lines("  - a", "    - b")), lines("1.1 a", "    1.1.1 b"));
});

if (failures > 0) {
	console.log(`\n${failures} failed`);
	process.exit(1);
}
console.log("\nAll passed");
