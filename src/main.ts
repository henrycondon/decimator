/**
 * Decimator — Multi-decimal list indentation for Obsidian
 *
 * Automatically indents multi-decimal ordered lists (1.1, 1.2, 1.2.1, etc.)
 * to reflect hierarchical structure. Intercepts Tab/Shift-Tab to promote
 * or demote decimal list items, and Enter to create next siblings.
 */

import {
	App,
	Editor,
	MarkdownView,
	Plugin,
	PluginSettingTab,
	Setting,
	Notice,
} from "obsidian";

import {
	EditorView,
	keymap,
	ViewUpdate,
} from "@codemirror/view";

import { EditorState, Transaction, Prec } from "@codemirror/state";

// ─────────────────────────────────────────────────────────────────────
// SETTINGS
// ─────────────────────────────────────────────────────────────────────

interface DecimatorSettings {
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
	 * "1.1". When enabled, any line starting with a bare number is a list item —
	 * including regular markdown ordered lists.
	 */
	topLevelNumbers: boolean;
}

const DEFAULT_SETTINGS: DecimatorSettings = {
	enabled: true,
	indentSize: 4,
	autoNumberOnEnter: true,
	autoIndent: true,
	trailingPeriod: false,
	topLevelNumbers: false,
};

// ─────────────────────────────────────────────────────────────────────
// DECIMAL NUMBER PARSING UTILITIES
// ─────────────────────────────────────────────────────────────────────

/** Regex: optional leading whitespace, then 2+ dot-separated numbers, an optional trailing period, then a space (or end of line). */
const DECIMAL_RE = /^(\s*)(\d+(?:\.\d+)+\.?)(\s.*)?$/;

/** Same, but also accepts a single top-level number ("1" or "1."). */
const DECIMAL_RE_WITH_SINGLE = /^(\s*)(\d+(?:\.\d+)*\.?)(\s.*)?$/;

interface ParsedDecimal {
	segments: number[];
	textAfter: string;
	leadingWhitespace: string;
	/** The number exactly as it appears in the line, including any trailing period. */
	rawNumber: string;
}

/** Parse a line of text to extract a decimal list number, or return null. */
function parseDecimalNumber(lineText: string, includeTopLevel = false): ParsedDecimal | null {
	const m = lineText.match(includeTopLevel ? DECIMAL_RE_WITH_SINGLE : DECIMAL_RE);
	if (!m) return null;
	return {
		leadingWhitespace: m[1],
		rawNumber: m[2],
		segments: m[2].replace(/\.$/, "").split(".").map(Number),
		textAfter: m[3] ?? "",
	};
}

/** Format segments back into a decimal string, e.g. [1, 2, 3] → "1.2.3" (or "1.2.3." with a trailing period). */
function formatDecimalNumber(segments: number[], trailingPeriod = false): string {
	return segments.join(".") + (trailingPeriod ? "." : "");
}

/**
 * Depth of an item. With top-level numbers enabled, "1" is depth 0 and "1.1"
 * is depth 1; otherwise "1.1" is a top-level item at depth 0.
 */
function getDepth(segments: number[], settings: DecimatorSettings): number {
	return settings.topLevelNumbers
		? segments.length - 1
		: Math.max(0, segments.length - 2);
}

/** Increment the last segment: [1,2,3] → [1,2,4] */
function nextSibling(segments: number[]): number[] {
	const result = [...segments];
	result[result.length - 1]++;
	return result;
}

/** Append .1 to go deeper: [1,2] → [1,2,1] */
function demote(segments: number[]): number[] {
	return [...segments, 1];
}

/** Build the indentation string for a given set of segments. */
function indentForSegments(segments: number[], settings: DecimatorSettings): string {
	return " ".repeat(getDepth(segments, settings) * settings.indentSize);
}

/** Build a full line from segments, text, and settings. */
function buildLine(segments: number[], textAfter: string, settings: DecimatorSettings): string {
	return indentForSegments(segments, settings)
		+ formatDecimalNumber(segments, settings.trailingPeriod)
		+ textAfter;
}

// ─────────────────────────────────────────────────────────────────────
// MAIN PLUGIN
// ─────────────────────────────────────────────────────────────────────

export default class DecimatorPlugin extends Plugin {
	settings: DecimatorSettings = DEFAULT_SETTINGS;

	private ribbonIconEl: HTMLElement | null = null;

	async onload() {
		await this.loadSettings();

		// Settings tab
		this.addSettingTab(new DecimatorSettingTab(this.app, this));

		// Ribbon icon — quick toggle
		this.ribbonIconEl = this.addRibbonIcon(
			"list-ordered",
			"Decimator",
			() => {
				this.settings.enabled = !this.settings.enabled;
				this.saveSettings();
				this.updateRibbonIcon();
				new Notice(
					`Decimator ${this.settings.enabled ? "enabled" : "disabled"}`
				);
			}
		);
		this.updateRibbonIcon();

		// Register CodeMirror 6 editor extensions
		// Prec.highest is required: Obsidian's core Enter/Tab handlers run at
		// higher precedence than plugin extensions registered at the default level.
		this.registerEditorExtension([
			Prec.highest(
				keymap.of([
					{ key: "Enter", run: (view) => this.handleEnter(view) },
					{ key: "Tab", run: (view) => this.handleTab(view) },
					{ key: "Shift-Tab", run: (view) => this.handleShiftTab(view) },
				])
			),
			EditorView.updateListener.of((update) => this.handleAutoIndent(update)),
		]);

		// Commands
		this.addCommand({
			id: "reindent-current-file",
			name: "Renumber and re-indent decimal lists in current file",
			editorCallback: (editor: Editor, view: MarkdownView) => {
				if (!this.settings.enabled) {
					new Notice("Decimator is disabled");
					return;
				}
				this.reindentFile(editor);
				new Notice("Renumbered and re-indented decimal lists");
			},
		});

		console.log("Decimator loaded");
	}

	onunload() {
		console.log("Decimator unloaded");
	}

	async loadSettings() {
		this.settings = Object.assign(
			{},
			DEFAULT_SETTINGS,
			await this.loadData()
		);
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}

	private updateRibbonIcon() {
		if (!this.ribbonIconEl) return;
		if (this.settings.enabled) {
			this.ribbonIconEl.removeClass("decimator-disabled");
			this.ribbonIconEl.ariaLabel = "Decimator (enabled — click to disable)";
		} else {
			this.ribbonIconEl.addClass("decimator-disabled");
			this.ribbonIconEl.ariaLabel = "Decimator (disabled — click to enable)";
		}
	}

	// ─────────────────────────────────────────────────────────────────
	// ENTER HANDLER
	// ─────────────────────────────────────────────────────────────────

	private handleEnter(view: EditorView): boolean {
		if (!this.settings.enabled || !this.settings.autoNumberOnEnter) return false;

		const state = view.state;
		const sel = state.selection.main;
		if (!sel.empty) return false;

		const lineObj = state.doc.lineAt(sel.head);
		const parsed = parseDecimalNumber(lineObj.text, this.settings.topLevelNumbers);
		if (!parsed) return false;

		const hasContent = parsed.textAfter.trim().length > 0;

		if (!hasContent) {
			// Empty decimal line (number only) — exit the list: clear the line
			view.dispatch({
				changes: { from: lineObj.from, to: lineObj.to, insert: "" },
			});
			return true;
		}

		// Has content — insert a new line with the next sibling number, matching
		// the current line's indentation so it lands on the same level.
		const sibling = nextSibling(parsed.segments);
		const newLineText = "\n" + parsed.leadingWhitespace
			+ formatDecimalNumber(sibling, this.settings.trailingPeriod) + " ";

		view.dispatch({
			changes: [
				{ from: sel.head, insert: newLineText },
				...this.renumberFollowing(state, lineObj.number, sibling),
			],
			selection: { anchor: sel.head + newLineText.length },
		});
		return true;
	}

	/**
	 * Build changes that renumber list items after `afterLineNumber` to make
	 * room for a newly inserted sibling numbered `inserted`. Following siblings
	 * at the same level — and descendants of those siblings — get their segment
	 * at the sibling's level incremented (1.2 → 1.3, 1.2.1 → 1.3.1). Descendants
	 * of earlier siblings are left alone. Scanning stops when the parent's scope
	 * ends: a shallower item, an item under a different parent, or non-list text.
	 */
	private renumberFollowing(
		state: EditorState,
		afterLineNumber: number,
		inserted: number[]
	): { from: number; to: number; insert: string }[] {
		const changes: { from: number; to: number; insert: string }[] = [];
		const doc = state.doc;
		const level = inserted.length;
		const prefix = inserted.slice(0, -1);

		for (let i = afterLineNumber + 1; i <= doc.lines; i++) {
			const line = doc.line(i);
			if (line.text.trim().length === 0) continue; // blank lines don't end the list
			const p = parseDecimalNumber(line.text, this.settings.topLevelNumbers);
			if (!p) break;
			if (p.segments.length < level) break; // left the parent's scope
			if (!prefix.every((v, idx) => p.segments[idx] === v)) break; // different parent

			if (p.segments.length === level || p.segments[level - 1] >= inserted[level - 1]) {
				const shifted = [...p.segments];
				shifted[level - 1]++;
				const numberFrom = line.from + p.leadingWhitespace.length;
				const numberTo = numberFrom + p.rawNumber.length;
				changes.push({
					from: numberFrom,
					to: numberTo,
					insert: formatDecimalNumber(shifted, this.settings.trailingPeriod),
				});
			}
		}
		return changes;
	}

	// ─────────────────────────────────────────────────────────────────
	// TAB HANDLER — DEMOTE (go deeper)
	// ─────────────────────────────────────────────────────────────────

	private handleTab(view: EditorView): boolean {
		if (!this.settings.enabled) return false;

		const state = view.state;
		const sel = state.selection.main;
		const lineObj = state.doc.lineAt(sel.head);
		const parsed = parseDecimalNumber(lineObj.text, this.settings.topLevelNumbers);
		if (!parsed) return false;

		// Demote: append .1
		const tp = this.settings.trailingPeriod;
		const demoted = demote(parsed.segments);
		const newLine = buildLine(demoted, parsed.textAfter, this.settings);

		// Compute new cursor position: keep it at the same relative offset from the number end
		const oldNumberEnd = lineObj.from + parsed.leadingWhitespace.length + parsed.rawNumber.length;
		const newIndent = indentForSegments(demoted, this.settings);
		const newNumberEnd = lineObj.from + newIndent.length + formatDecimalNumber(demoted, tp).length;
		const cursorOffset = sel.head - oldNumberEnd;
		const newCursor = Math.max(newNumberEnd, newNumberEnd + cursorOffset);

		view.dispatch({
			changes: { from: lineObj.from, to: lineObj.to, insert: newLine },
			selection: { anchor: Math.min(newCursor, lineObj.from + newLine.length) },
		});
		return true;
	}

	// ─────────────────────────────────────────────────────────────────
	// SHIFT-TAB HANDLER — PROMOTE (go shallower)
	// ─────────────────────────────────────────────────────────────────

	private handleShiftTab(view: EditorView): boolean {
		if (!this.settings.enabled) return false;

		const state = view.state;
		const sel = state.selection.main;
		const lineObj = state.doc.lineAt(sel.head);
		const parsed = parseDecimalNumber(lineObj.text, this.settings.topLevelNumbers);
		if (!parsed) return false;

		// Can't promote past the minimum depth (1 segment with top-level numbers, else 2)
		const minSegments = this.settings.topLevelNumbers ? 1 : 2;
		if (parsed.segments.length <= minSegments) return false;

		// Remove last segment to get the target depth's prefix
		const parentSegments = parsed.segments.slice(0, -1);
		const targetDepth = parentSegments.length; // number of segments at target level

		// Scan backward to find the last item at the target depth
		const promoted = this.findPromotedNumber(view, lineObj.number, targetDepth);

		const tp = this.settings.trailingPeriod;
		const newLine = buildLine(promoted, parsed.textAfter, this.settings);

		const oldNumberEnd = lineObj.from + parsed.leadingWhitespace.length + parsed.rawNumber.length;
		const newIndent = indentForSegments(promoted, this.settings);
		const newNumberEnd = lineObj.from + newIndent.length + formatDecimalNumber(promoted, tp).length;
		const cursorOffset = sel.head - oldNumberEnd;
		const newCursor = Math.max(newNumberEnd, newNumberEnd + cursorOffset);

		view.dispatch({
			changes: { from: lineObj.from, to: lineObj.to, insert: newLine },
			selection: { anchor: Math.min(newCursor, lineObj.from + newLine.length) },
		});
		return true;
	}

	/**
	 * Scan backward from the current line to find the last decimal number
	 * at the target depth (number of segments). Increment its last segment
	 * to produce the promoted number.
	 */
	private findPromotedNumber(view: EditorView, currentLineNumber: number, targetSegmentCount: number): number[] {
		const doc = view.state.doc;

		for (let i = currentLineNumber - 1; i >= 1; i--) {
			const line = doc.line(i);
			const p = parseDecimalNumber(line.text, this.settings.topLevelNumbers);
			if (!p) continue;

			if (p.segments.length === targetSegmentCount) {
				// Found a sibling at the target depth — increment last segment
				return nextSibling(p.segments);
			}
		}

		// No prior sibling found at that depth — derive from parent
		// e.g. promoting 1.1.1 when nothing at depth 2 exists above → use [1, 2]
		// We go up from the current line's segments: take the parent prefix and increment
		// the last segment of that prefix
		const currentLine = doc.line(currentLineNumber);
		const currentParsed = parseDecimalNumber(currentLine.text, this.settings.topLevelNumbers);
		if (currentParsed) {
			const parent = currentParsed.segments.slice(0, targetSegmentCount);
			parent[parent.length - 1]++;
			return parent;
		}

		// Fallback (shouldn't happen)
		const fallback = new Array(targetSegmentCount).fill(1);
		return fallback;
	}

	// ─────────────────────────────────────────────────────────────────
	// AUTO-INDENT ON INPUT
	// ─────────────────────────────────────────────────────────────────

	private handleAutoIndent(update: ViewUpdate): void {
		if (!this.settings.enabled || !this.settings.autoIndent) return;
		if (!update.docChanged) return;

		// Only trigger on user input (not our own dispatches)
		let isUserInput = false;
		update.transactions.forEach((tr) => {
			if (tr.isUserEvent("input.type") || tr.isUserEvent("input")) {
				isUserInput = true;
			}
		});
		if (!isUserInput) return;

		// Check if the user just typed a space after a decimal number
		const sel = update.state.selection.main;
		const lineObj = update.state.doc.lineAt(sel.head);
		const parsed = parseDecimalNumber(lineObj.text, this.settings.topLevelNumbers);
		if (!parsed) return;

		// Only auto-indent if the space was just typed (cursor is right after "number ")
		const expectedCursorPos = lineObj.from + parsed.leadingWhitespace.length
			+ parsed.rawNumber.length + 1; // +1 for the space

		// The text after should start with a single space and cursor should be right there
		if (parsed.textAfter !== " " || sel.head !== expectedCursorPos) return;

		// Check if indentation already matches
		const correctIndent = indentForSegments(parsed.segments, this.settings);
		if (parsed.leadingWhitespace === correctIndent) return;

		// Fix the indentation. Dispatching synchronously from an update listener
		// throws ("update in progress"), so defer to a microtask and re-verify
		// the line is unchanged before applying.
		const view = update.view;
		const lineFrom = lineObj.from;
		const lineText = lineObj.text;
		const tp = this.settings.trailingPeriod;
		const newLine = correctIndent + formatDecimalNumber(parsed.segments, tp) + parsed.textAfter;

		queueMicrotask(() => {
			const doc = view.state.doc;
			if (lineFrom > doc.length) return;
			const line = doc.lineAt(lineFrom);
			if (line.from !== lineFrom || line.text !== lineText) return;

			const newCursorPos = line.from + correctIndent.length
				+ formatDecimalNumber(parsed.segments, tp).length + 1;

			view.dispatch({
				changes: { from: line.from, to: line.to, insert: newLine },
				selection: { anchor: newCursorPos },
			});
		});
	}

	// ─────────────────────────────────────────────────────────────────
	// RENUMBER & RE-INDENT FILE COMMAND
	// ─────────────────────────────────────────────────────────────────

	private reindentFile(editor: Editor): void {
		const lineCount = editor.lineCount();

		// Walk top to bottom, tracking the expected number path for the current
		// contiguous list block. The first item of a block anchors the numbering
		// (a block starting at 2.1 stays 2.x); everything after it is renumbered
		// sequentially. Non-list text ends a block; blank lines don't.
		let counters: number[] | null = null;

		for (let i = 0; i < lineCount; i++) {
			const lineText = editor.getLine(i);
			if (lineText.trim().length === 0) continue;

			const parsed = parseDecimalNumber(lineText, this.settings.topLevelNumbers);
			if (!parsed) {
				counters = null;
				continue;
			}

			if (counters === null) {
				counters = [...parsed.segments];
			} else if (parsed.segments.length > counters.length) {
				// Descend — one level at a time, however deep the line claims to be
				counters = [...counters, 1];
			} else {
				// Sibling at this or an ancestor level — pop to that level, increment
				counters = counters.slice(0, parsed.segments.length);
				counters[counters.length - 1]++;
			}

			const newLine = buildLine(counters, parsed.textAfter, this.settings);
			if (newLine !== lineText) {
				editor.setLine(i, newLine);
			}
		}
	}
}

// ─────────────────────────────────────────────────────────────────────
// SETTINGS TAB
// ─────────────────────────────────────────────────────────────────────

class DecimatorSettingTab extends PluginSettingTab {
	plugin: DecimatorPlugin;

	constructor(app: App, plugin: DecimatorPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		new Setting(containerEl)
			.setName("Enabled")
			.setDesc("Toggle Decimator on or off")
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.enabled)
					.onChange(async (value) => {
						this.plugin.settings.enabled = value;
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("Indent size")
			.setDesc("Number of spaces per decimal level")
			.addDropdown((dropdown) =>
				dropdown
					.addOption("2", "2 spaces")
					.addOption("4", "4 spaces")
					.setValue(String(this.plugin.settings.indentSize))
					.onChange(async (value) => {
						this.plugin.settings.indentSize = parseInt(value);
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("Auto-number on Enter")
			.setDesc(
				"When pressing Enter at the end of a decimal list item, automatically insert the next sibling number"
			)
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.autoNumberOnEnter)
					.onChange(async (value) => {
						this.plugin.settings.autoNumberOnEnter = value;
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("Auto-indent")
			.setDesc(
				"Automatically adjust indentation when typing a space after a decimal number"
			)
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.autoIndent)
					.onChange(async (value) => {
						this.plugin.settings.autoIndent = value;
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("Trailing period")
			.setDesc(
				'Write numbers with a trailing period ("1.1." instead of "1.1"). Existing numbers convert as they are edited, or all at once with the renumber command.'
			)
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.trailingPeriod)
					.onChange(async (value) => {
						this.plugin.settings.trailingPeriod = value;
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("Top-level numbers")
			.setDesc(
				'Also manage single top-level numbers ("1" or "1.") as the level above "1.1". Note: when enabled, any line starting with a bare number is treated as a list item — including regular markdown ordered lists ("1. item").'
			)
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.topLevelNumbers)
					.onChange(async (value) => {
						this.plugin.settings.topLevelNumbers = value;
						await this.plugin.saveSettings();
					})
			);
	}
}
