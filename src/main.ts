/**
 * Decimator — Multi-decimal list indentation for Obsidian
 *
 * Automatically indents multi-decimal ordered lists (1.1, 1.2, 1.2.1, etc.)
 * to reflect hierarchical structure. Intercepts Tab/Shift-Tab to promote
 * or demote decimal list items.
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
}

const DEFAULT_SETTINGS: DecimatorSettings = {
	enabled: true,
	indentSize: 4,
	autoNumberOnEnter: true,
};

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

		// TODO: Register editor extensions (CodeMirror 6) for:
		//   - Detecting multi-decimal lines and adjusting indentation
		//   - Tab handler: demote (increase depth, e.g. 1.1 → 1.1.1)
		//   - Shift-Tab handler: promote (decrease depth, e.g. 1.1.1 → 1.1)
		//   - Enter handler: auto-insert next sibling number

		// Commands
		this.addCommand({
			id: "reindent-current-file",
			name: "Re-indent all decimal lists in current file",
			editorCallback: (editor: Editor, view: MarkdownView) => {
				if (!this.settings.enabled) {
					new Notice("Decimator is disabled");
					return;
				}
				// TODO: implement full-file re-indent
				new Notice("Re-indented decimal lists");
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
	}
}
