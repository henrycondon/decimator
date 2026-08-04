# Decimator

Multi-decimal list numbering for [Obsidian](https://obsidian.md). Decimator manages ordered lists that use multi-decimal numbers (`1.1`, `1.2`, `1.2.1`, …), keeping the numbering sequential and the indentation in sync with the hierarchy.

```
1.1 Project overview
1.2 Requirements
    1.2.1 Functional
    1.2.2 Non-functional
1.3 Timeline
```

## Features

- **Enter** at the end of a decimal item inserts the next sibling (`1.2` → `1.3`) at the same level, and renumbers the items below to make room — `1.3` becomes `1.4`, and children follow their parents (`1.3.1` → `1.4.1`).
- **Tab** demotes an item one level deeper (`1.2` → `1.2.1`) and indents it.
- **Shift-Tab** promotes an item back up, scanning earlier lines to pick the correct sibling number.
- **Auto-indent**: typing a space after a decimal number snaps the line to the indentation matching its depth.
- **Renumber and re-indent** command normalizes the whole file in one pass: closes numbering gaps (`1.1, 1.2, 1.4` → `1.1, 1.2, 1.3`) and fixes indentation.
- Optional **trailing period** style (`1.1.` instead of `1.1`). Both styles are always recognized; the setting controls what Decimator writes.

By default, two-segment numbers (`1.1`) are treated as top-level items and sit flush left, and plain markdown ordered lists (`1.`) are ignored entirely, so the two can coexist. Enable **Top-level numbers** in settings to also manage single numbers (`1` or `1.`) as the level above `1.1`:

```
1 Introduction
    1.1 Background
    1.2 Scope
        1.2.1 In scope
2 Methods
```

Be aware that with this on, any line starting with a bare number is treated as a list item — including regular markdown ordered lists and prose like `2026 was a good year`.

Lists are grouped into blocks: non-list text (headings, paragraphs) ends a block, while blank lines within a list do not. Renumbering anchors on the first item of each block, so a block that starts at `2.1` keeps its `2.x` prefix.

## Settings

- **Enabled** — master toggle (also available from the ribbon icon).
- **Indent size** — 2 or 4 spaces per level.
- **Auto-number on Enter** — toggle the Enter behavior.
- **Auto-indent** — toggle indentation-fixing as you type.
- **Trailing period** — write `1.1.` instead of `1.1`.
- **Top-level numbers** — also manage single numbers (`1`, `1.`) as the level above `1.1`.

## Installation

Until the plugin is available in the community plugin browser:

- **With [BRAT](https://github.com/TfTHacker/obsidian42-brat):** add `henrycondon/decimator` as a beta plugin.
- **Manually:** download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/henrycondon/decimator/releases/latest) into `<your vault>/.obsidian/plugins/decimator/`, then enable Decimator in **Settings → Community plugins**.

## Development

```bash
npm install
npm run dev        # watch build
npm run build      # production build
npm run typecheck
```

Symlink the repo into a test vault's `.obsidian/plugins/` directory and reload Obsidian after changes.

## License

[MIT](LICENSE)
