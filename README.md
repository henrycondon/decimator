# Decimator

Decimal outline numbering for [Obsidian](https://obsidian.md): lists numbered `1.1`, `1.2`, `1.2.1` that number, indent and renumber themselves as you type.

![Building a five-level decimal list with Enter, Tab and Shift-Tab, then moving items and their children with Option-Up and Option-Down](assets/demo.gif)

*Animation rendered from the plugin's own list logic.*

Obsidian treats `1.2.1` as plain text. Decimator makes it behave like a list:

| Key | What it does |
|---|---|
| **Enter** | Adds the next item (`1.2` → `1.3`) and renumbers everything below, children included |
| **Tab** | Nests the item under the one above (`1.3` → `1.2.1`) |
| **Shift-Tab** | Moves it back out (`1.2.1` → `1.3`) |
| **Alt-Up / Alt-Down** | Moves the item, with its children, past its neighbor |

The numbers are ordinary text in your note, and normal markdown lists (`-`, `1.`) are left alone unless you ask otherwise. It also indents decimal lists in reading view, converts existing bulleted lists, and can number sub-levels from 0 or 1.

## Installation

Until the plugin is available in the community plugin browser:

- **With [BRAT](https://github.com/TfTHacker/obsidian42-brat):** add `henrycondon/decimator` as a beta plugin.
- **Manually:** download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/henrycondon/decimator/releases/latest) into `<your vault>/.obsidian/plugins/decimator/`, then enable Decimator in **Settings → Community plugins**.

## Features

- **Enter** at the end of a decimal item inserts the next sibling (`1.2` → `1.3`) at the same level, and renumbers the items below to make room — `1.3` becomes `1.4`, and children follow their parents (`1.3.1` → `1.4.1`). On an item that already has children, Enter adds a new first child instead. Enter on an empty item exits the list. In the middle of an item, Enter moves the rest of the line to the new item.
- **Tab** nests an item under the item above it, as that item's next child: on `1.2.3`, Tab gives `1.2.2.1` (or `1.2.2.4` if `1.2.2` already has three children). Its children move with it, and the items after it shift up to close the gap. The first item in a group has nothing to nest under, so Tab leaves it alone.
- **Shift-Tab** does the reverse: `1.2.2.1` becomes `1.2.3`, later items shift down to make room, and any siblings that followed it become its children.
- **Alt-Up / Alt-Down** (Option on a Mac) move an item up or down past its neighbor at the same level. Its children go with it and the two trade numbers; an item never leaves its parent this way.
- **Select several items** and Tab or Shift-Tab moves them together, each keeping its own children.
- Renumbering after a key press only touches what the edit disturbed. It stops at the first item that already has the right number, or that belongs to a different group (a `2.x` run after `1.x` items).
- **Sub-levels start at 1 or 0** — your choice. By default a new sub-level under `2` starts at `2.1`; set it to 0 for `2.0`, or to *Match the list* to follow whatever the surrounding items do.
- **Reading view**: decimal lists keep their indentation and number coloring in reading view, where markdown alone would show them as flat lines of text.
- **Auto-indent**: typing a space after a decimal number snaps the line to the indentation matching its depth.
- **Renumber and re-indent** command normalizes the whole file in one pass: closes numbering gaps (`1.1, 1.2, 1.4` → `1.1, 1.2, 1.3`) and fixes indentation.
- **Convert bulleted or numbered list to decimal list** command turns an existing markdown list (`-`, `*`, `+`, `1.`) into a decimal one, reading each item's level from its indentation. It converts the list under the cursor, or just the lines you select.
- Optional **trailing period** style (`1.1.` instead of `1.1`). Both styles are always recognized; the setting controls what Decimator writes.

By default, two-segment numbers (`1.1`) are treated as top-level items and sit flush left, and plain markdown ordered lists (`1.`) are ignored entirely, so the two can coexist. Enable **Top-level numbers** in settings to also manage single numbers (`1` or `1.`) as the level above `1.1`:

```
1 Introduction
    1.1 Background
    1.2 Scope
        1.2.1 In scope
2 Methods
```

Turning this on doesn't change any notes by itself, but from then on any unindented line starting with a bare number is treated as a list item — including top-level markdown ordered lists (Tab on `2. item` gives `1.1`) and prose like `2026 was a good year`. Indented (nested) markdown lists are left alone, and bare numbers keep the style they were typed in (`1.` stays `1.`), so markdown lists stay valid.

Lists are grouped into blocks: non-list text (headings, paragraphs) ends a block, while blank lines within a list do not. Renumbering anchors on the first item of each block, so a block that starts at `2.1` keeps its `2.x` prefix.

## Limitations

- **The indentation in reading view comes from the plugin.** `1.1` isn't markdown list syntax, so anywhere Decimator isn't running — another markdown app, Obsidian Publish, a vault without the plugin — the items show as plain lines of text without indentation. The numbers themselves are ordinary text in the note and go wherever it goes.
- A list item indented four or more spaces straight after a heading or a blank line is a markdown code block, and renders as one in reading view. Keep the first item of a list flush left (the renumber command does this).
- **Any line that starts with a decimal number is a list item**, including prose like `3.14 is a good approximation` — Enter there offers `3.15`. Press Enter again to clear it, or switch Decimator off from the ribbon icon.
- Alt-Up and Alt-Down move the item under the cursor (and its children), not a multi-line selection.

## Commands and right-click menu

Everything the keys do is also a command, so you can assign your own hotkeys or add them to the mobile toolbar (phones have no Tab key):

- **Nest item one level deeper** (Tab)
- **Move item one level out** (Shift-Tab)
- **Move item up** / **Move item down** (Alt-Up / Alt-Down)
- **Renumber and re-indent decimal lists in current file**
- **Convert bulleted or numbered list to decimal list**

The same actions are in the editor's right-click menu, under **Decimator**: the item actions when you right-click a decimal item, and **Convert to decimal list** when you right-click a bulleted or numbered one. Elsewhere the menu is unchanged.

## Settings

- **Enabled** — master toggle (also available from the ribbon icon).
- **Indent size** — 2 or 4 spaces per level.
- **Auto-number on Enter** — toggle the Enter behavior.
- **Auto-indent** — toggle indentation-fixing as you type.
- **Sub-levels start at** — the first number of a new sub-level: `1` (default), `0`, or *Match the list* (0 when the surrounding items are numbered from 0, otherwise 1). The renumber command applies it to existing sub-levels too.
- **Trailing period** — write `1.1.` instead of `1.1`.
- **Top-level numbers** — also manage single numbers (`1`, `1.`) as the level above `1.1`.
- **Letter roots** — also manage numbers with an uppercase letter root (`A1.2.3`) for index notes. The letters are kept as-is and only the numbers change; each root (`A`, `B`, …) is a separate list. Off by default.
- **Style numbers like list markers** — color `1.1` the way Obsidian colors markdown list numbers (`1.`), so every level looks the same. On by default.
- **Render in reading view** — indent decimal lists in reading view. Display only; your notes aren't changed. On by default.

## Development

```bash
npm install
npm run dev        # watch build
npm run build      # production build
npm run typecheck
npm test           # headless tests for the list logic and reading-view renderer
```

Symlink the repo into a test vault's `.obsidian/plugins/` directory and reload Obsidian after changes.

## How it was built

Decimator was built with the help of AI (Anthropic's Claude). The numbering logic and the reading-view renderer are covered by automated tests (`npm test`).

## License

[MIT](LICENSE)
