/**
 * Decimator — Multi-decimal list indentation for Obsidian
 *
 * Numbers and indents multi-decimal lists (1.1, 1.2, 1.2.1, etc.). Enter adds
 * the next item, Tab/Shift-Tab nest and un-nest, and the numbers below are
 * renumbered to match.
 */

import {
	App,
	Editor,
	MarkdownView,
	Menu,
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

import { Prec, TransactionSpec } from "@codemirror/state";

import { numberStyler } from "./decorations";
import { renderDecimalLists } from "./reading";

import {
	DecimatorSettings,
	DEFAULT_SETTINGS,
	parseDecimalNumber,
	indentForLine,
	enterSpec,
	indentSpec,
	outdentSpec,
	moveSpec,
	renumberLines,
	convertToDecimal,
	isMarkdownItem,
} from "./lists";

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
			async () => {
				this.settings.enabled = !this.settings.enabled;
				await this.saveSettings();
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
					{ key: "Alt-ArrowUp", run: (view) => this.handleMove(view, -1) },
					{ key: "Alt-ArrowDown", run: (view) => this.handleMove(view, 1) },
				])
			),
			EditorView.updateListener.of((update) => this.handleAutoIndent(update)),
			numberStyler(() => this.settings),
		]);

		// Reading view: markdown renders decimal lists flat, so lay them out again
		this.registerMarkdownPostProcessor((el) => {
			if (!this.settings.enabled || !this.settings.renderReadingView) return;
			renderDecimalLists(el, this.settings);
		});

		// Right-click menu: the actions that apply to the line under the cursor
		this.registerEvent(
			this.app.workspace.on("editor-menu", (menu, editor) => this.addMenuItems(menu, editor))
		);

		// Commands
		// The key actions as commands too, so they can be given other hotkeys
		// or added to the mobile toolbar (where there is no Tab key).
		const itemCommands: [string, string, (view: EditorView) => boolean][] = [
			["nest-item", "Nest item one level deeper", (view) => this.handleTab(view)],
			["unnest-item", "Move item one level out", (view) => this.handleShiftTab(view)],
			["move-item-up", "Move item up", (view) => this.handleMove(view, -1)],
			["move-item-down", "Move item down", (view) => this.handleMove(view, 1)],
		];
		for (const [id, name, run] of itemCommands) {
			this.addCommand({
				id,
				name,
				editorCallback: (editor: Editor) => {
					const view = this.editorView(editor);
					if (view) run(view);
				},
			});
		}

		this.addCommand({
			id: "reindent-current-file",
			name: "Renumber and re-indent decimal lists in current file",
			editorCallback: (editor: Editor) => {
				this.runRenumber(editor);
			},
		});

		this.addCommand({
			id: "convert-list",
			name: "Convert bulleted or numbered list to decimal list",
			editorCallback: (editor: Editor) => {
				this.runConvert(editor);
			},
		});
	}

	/** Obsidian's Editor wraps the CodeMirror view the key handlers work on. */
	private editorView(editor: Editor): EditorView | undefined {
		return (editor as unknown as { cm?: EditorView }).cm;
	}

	private runRenumber(editor: Editor): void {
		if (!this.settings.enabled) {
			new Notice("Decimator is disabled");
			return;
		}
		this.reindentFile(editor);
		new Notice("Renumbered and re-indented decimal lists");
	}

	private runConvert(editor: Editor): void {
		if (!this.settings.enabled) {
			new Notice("Decimator is disabled");
			return;
		}
		const count = this.convertList(editor);
		new Notice(
			count > 0
				? `Converted ${count} list ${count === 1 ? "item" : "items"}`
				: "No bulleted or numbered list here. Put the cursor in one, or select the lines to convert."
		);
	}

	/**
	 * Add Decimator's actions to the editor's right-click menu, in a flyout
	 * under "Decimator". Only the ones
	 * that apply are shown: item actions on a decimal item, convert on a
	 * markdown list item or a selection containing one. Elsewhere the menu is
	 * left alone.
	 */
	private addMenuItems(menu: Menu, editor: Editor): void {
		if (!this.settings.enabled) return;

		const from = editor.getCursor("from").line;
		const to = editor.getCursor("to").line;
		let onDecimal = false;
		let onMarkdown = false;
		for (let i = from; i <= to; i++) {
			const text = editor.getLine(i);
			if (parseDecimalNumber(text, this.settings)) onDecimal = true;
			else if (isMarkdownItem(text)) onMarkdown = true;
		}
		if (!onDecimal && !onMarkdown) return;

		// Group the actions in a "Decimator" flyout. setSubmenu isn't in
		// Obsidian's typings, so check for it and fall back to listing the
		// actions directly in the menu.
		let target = menu;
		menu.addItem((item) => {
			item.setSection("decimator").setTitle("Decimator").setIcon("list-ordered");
			const withSubmenu = item as unknown as { setSubmenu?: () => Menu };
			if (typeof withSubmenu.setSubmenu === "function") target = withSubmenu.setSubmenu();
			else item.setIsLabel(true);
		});

		const add = (title: string, icon: string, run: () => void) => {
			target.addItem((item) => item.setSection("decimator").setTitle(title).setIcon(icon).onClick(run));
		};
		const key = (run: (view: EditorView) => boolean) => () => {
			const view = this.editorView(editor);
			if (view) run(view);
		};

		if (onDecimal) {
			add("Nest item one level deeper", "indent", key((view) => this.handleTab(view)));
			add("Move item one level out", "outdent", key((view) => this.handleShiftTab(view)));
			add("Move item up", "arrow-up", key((view) => this.handleMove(view, -1)));
			add("Move item down", "arrow-down", key((view) => this.handleMove(view, 1)));
			add("Renumber and re-indent decimal lists", "list-ordered", () => this.runRenumber(editor));
		}
		if (onMarkdown) {
			add("Convert to decimal list", "list-tree", () => this.runConvert(editor));
		}
	}

	async loadSettings() {
		this.settings = Object.assign(
			{},
			DEFAULT_SETTINGS,
			await this.loadData()
		);
	}

	/** Persist settings and refresh everything that reads them (ribbon icon, editor styling, reading view). */
	async saveSettings() {
		await this.saveData(this.settings);
		this.updateRibbonIcon();
		this.app.workspace.updateOptions();
		for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
			if (leaf.view instanceof MarkdownView) leaf.view.previewMode.rerender(true);
		}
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
	// KEY HANDLERS — logic lives in lists.ts
	// ─────────────────────────────────────────────────────────────────

	private handleEnter(view: EditorView): boolean {
		if (!this.settings.enabled || !this.settings.autoNumberOnEnter) return false;
		return this.apply(view, enterSpec(view.state, this.settings));
	}

	/** Tab — demote: nest under the previous sibling. */
	private handleTab(view: EditorView): boolean {
		if (!this.settings.enabled) return false;
		return this.apply(view, indentSpec(view.state, this.settings));
	}

	/** Shift-Tab — promote: become the parent's next sibling. */
	private handleShiftTab(view: EditorView): boolean {
		if (!this.settings.enabled) return false;
		return this.apply(view, outdentSpec(view.state, this.settings));
	}

	/** Alt-Up / Alt-Down — swap the item and its subtree with the sibling above or below. */
	private handleMove(view: EditorView, dir: -1 | 1): boolean {
		if (!this.settings.enabled) return false;
		return this.apply(view, moveSpec(view.state, this.settings, dir));
	}

	/** Dispatch a key action's transaction. Null means the line isn't ours — let the key fall through. */
	private apply(view: EditorView, spec: TransactionSpec | null): boolean {
		if (!spec) return false;
		if (spec.changes) view.dispatch({ ...spec, scrollIntoView: true });
		return true;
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
		const parsed = parseDecimalNumber(lineObj.text, this.settings);
		if (!parsed) return;

		// Only auto-indent if the space was just typed (cursor is right after "number ")
		const expectedCursorPos = lineObj.from + parsed.leadingWhitespace.length
			+ parsed.rawNumber.length + 1; // +1 for the space

		// The text after should start with a single space and cursor should be right there
		if (parsed.textAfter !== " " || sel.head !== expectedCursorPos) return;

		// Check if indentation already matches
		const correctIndent = indentForLine(update.state.doc, lineObj.number, parsed, this.settings);
		if (parsed.leadingWhitespace === correctIndent) return;

		// Fix the indentation only — the number stays as typed. Dispatching
		// synchronously from an update listener throws ("update in progress"),
		// so defer to a microtask and re-verify the line is unchanged before applying.
		const view = update.view;
		const lineFrom = lineObj.from;
		const lineText = lineObj.text;

		queueMicrotask(() => {
			const doc = view.state.doc;
			if (lineFrom > doc.length) return;
			const line = doc.lineAt(lineFrom);
			if (line.from !== lineFrom || line.text !== lineText) return;

			view.dispatch({
				changes: { from: line.from, to: line.from + parsed.leadingWhitespace.length, insert: correctIndent },
				selection: { anchor: line.from + correctIndent.length + parsed.rawNumber.length + 1 },
			});
		});
	}

	// ─────────────────────────────────────────────────────────────────
	// RENUMBER & RE-INDENT FILE COMMAND
	// ─────────────────────────────────────────────────────────────────

	private reindentFile(editor: Editor): void {
		const lines: string[] = [];
		for (let i = 0; i < editor.lineCount(); i++) lines.push(editor.getLine(i));
		this.replaceLines(editor, 0, lines, renumberLines(lines, this.settings));
	}

	/** Rewrite the changed lines (indexed from `firstLine`) as one edit, so a single undo reverts them. */
	private replaceLines(editor: Editor, firstLine: number, lines: string[], changed: { index: number; text: string }[]): void {
		if (changed.length === 0) return;
		editor.transaction({
			changes: changed.map(({ index, text }) => ({
				from: { line: firstLine + index, ch: 0 },
				to: { line: firstLine + index, ch: lines[index].length },
				text,
			})),
		});
	}

	// ─────────────────────────────────────────────────────────────────
	// CONVERT MARKDOWN LIST COMMAND
	// ─────────────────────────────────────────────────────────────────

	/**
	 * Convert the selected lines, or with no selection the bulleted/numbered
	 * list around the cursor, to a decimal list. Returns how many items changed.
	 */
	private convertList(editor: Editor): number {
		let first = editor.getCursor("from").line;
		let last = editor.getCursor("to").line;

		if (!editor.somethingSelected()) {
			if (!isMarkdownItem(editor.getLine(first))) return 0;
			// Grow over the whole list: its items, and blank lines between them
			const inList = (line: number) => {
				const text = editor.getLine(line);
				return isMarkdownItem(text) || text.trim().length === 0;
			};
			while (first > 0 && inList(first - 1)) first--;
			while (last < editor.lineCount() - 1 && inList(last + 1)) last++;
		}

		const lines: string[] = [];
		for (let i = first; i <= last; i++) lines.push(editor.getLine(i));
		const changed = convertToDecimal(lines, this.settings);
		this.replaceLines(editor, first, lines, changed);
		return changed.length;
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
						this.plugin.settings.indentSize = parseInt(value, 10);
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
			.setName("Sub-levels start at")
			.setDesc(
				'The number a new sub-level begins with: Tab on an item under "2" gives "2.1" or "2.0". "Match the list" uses 0 when the items around it are numbered from 0, otherwise 1. The renumber command applies this to existing sub-levels too.'
			)
			.addDropdown((dropdown) =>
				dropdown
					.addOption("1", "1 (2.1, 2.2, …)")
					.addOption("0", "0 (2.0, 2.1, …)")
					.addOption("auto", "Match the list")
					.setValue(this.plugin.settings.subLevelStart)
					.onChange(async (value) => {
						this.plugin.settings.subLevelStart = value as DecimatorSettings["subLevelStart"];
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
			.setName("Style numbers like list markers")
			.setDesc(
				'Color decimal numbers ("1.1") like Obsidian colors markdown list numbers ("1."), so every level looks the same. Changes how notes are displayed, not their contents.'
			)
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.styleNumbers)
					.onChange(async (value) => {
						this.plugin.settings.styleNumbers = value;
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("Render in reading view")
			.setDesc(
				'Indent decimal lists in reading view. "1.1" isn\'t markdown list syntax, so without this reading view shows the items as plain lines with no indentation. Changes how notes are displayed, not their contents.'
			)
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.renderReadingView)
					.onChange(async (value) => {
						this.plugin.settings.renderReadingView = value;
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("Top-level numbers")
			.setDesc(
				'Also manage single numbers ("1" or "1.") as the level above "1.1". Turning this on doesn\'t change any notes, but from then on Enter, Tab, Shift-Tab and the renumber command treat unindented markdown numbered lists ("1. item") as Decimator lists — Tab on "2. item" gives "1.1". Indented (nested) markdown lists are left alone.'
			)
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.topLevelNumbers)
					.onChange(async (value) => {
						this.plugin.settings.topLevelNumbers = value;
						await this.plugin.saveSettings();
					})
			);

		new Setting(containerEl)
			.setName("Letter roots")
			.setDesc(
				'Also manage numbers with an uppercase letter root ("A1.2.3"), for index notes. The letters stay as they are; Enter, Tab and Shift-Tab change only the numbers, and each root ("A", "B", …) is its own list. With top-level numbers on, "A1" is the top level.'
			)
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.letterRoots)
					.onChange(async (value) => {
						this.plugin.settings.letterRoots = value;
						await this.plugin.saveSettings();
					})
			);
	}
}
