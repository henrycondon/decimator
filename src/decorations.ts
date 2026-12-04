/**
 * Editor styling for decimal numbers. Obsidian already styles markdown list
 * markers ("1. "); "1.1" isn't markdown syntax, so without this it renders as
 * plain text and the levels look inconsistent.
 */

import { RangeSetBuilder } from "@codemirror/state";
import { Decoration, DecorationSet, EditorView, ViewPlugin, ViewUpdate } from "@codemirror/view";
import { DecimatorSettings, parseDecimalNumber } from "./lists";

const numberMark = Decoration.mark({ class: "decimator-number" });

/** Mark the number of every visible Decimator item, except the "1." lines Obsidian styles itself. */
function buildMarks(view: EditorView, settings: DecimatorSettings): DecorationSet {
	const builder = new RangeSetBuilder<Decoration>();
	if (!settings.enabled || !settings.styleNumbers) return builder.finish();

	const doc = view.state.doc;
	for (const { from, to } of view.visibleRanges) {
		for (let pos = from; pos <= to;) {
			const line = doc.lineAt(pos);
			const parsed = parseDecimalNumber(line.text, settings);
			const isMarkdownMarker = parsed !== null && !parsed.prefix
				&& parsed.segments.length === 1 && parsed.rawNumber.endsWith(".");
			if (parsed && !isMarkdownMarker) {
				const start = line.from + parsed.leadingWhitespace.length;
				builder.add(start, start + parsed.rawNumber.length, numberMark);
			}
			pos = line.to + 1;
		}
	}
	return builder.finish();
}

export function numberStyler(getSettings: () => DecimatorSettings) {
	return ViewPlugin.fromClass(
		class {
			decorations: DecorationSet;

			constructor(view: EditorView) {
				this.decorations = buildMarks(view, getSettings());
			}

			update(update: ViewUpdate) {
				// Rebuild on edits, scrolling, and settings changes (which reconfigure the editor)
				if (update.docChanged || update.viewportChanged || update.transactions.some((tr) => tr.reconfigured)) {
					this.decorations = buildMarks(update.view, getSettings());
				}
			}
		},
		{ decorations: (v) => v.decorations }
	);
}
