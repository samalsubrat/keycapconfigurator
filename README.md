# Keycap Configurator

A Next.js 16 (App Router) editor for keycap legend artwork. You design on a full keyboard preview, and two read-only pages show the same design laid out on the R1-R2 and R3-R4 manufacturing templates.

## Getting started

```bash
pnpm install
pnpm dev          # http://localhost:3000
```

| Command | What it does |
| --- | --- |
| `pnpm dev` | Development server |
| `pnpm build` / `pnpm start` | Production build / server |
| `pnpm lint` | ESLint |
| `pnpm test` | Vitest (jsdom), all `src/**/*.test.ts(x)` |
| `pnpm audit:svg` | Audits the SVGs in `public/`, writes `docs/recon/svg-audit.md` and regenerates `src/lib/slot-map.json` |

`pnpm-workspace.yaml` approves the build scripts of `msw`, `sharp` and `unrs-resolver`, and declines `esbuild`'s (its binary ships prebuilt). Keep these entries when updating dependencies.

## The editor

- **Left panel:** undo/redo, project settings, **Layers** for the active page, and **Pages**.
- **Centre:** the canvas of the active page.
- **Right panel:** Position, Layout, Character Fill, Key Colors and Typography for the selection. Controls are disabled when nothing is selected and show *Mixed* when the selected elements disagree.

Design page interactions:

| Action | Result |
| --- | --- |
| Click a key | Select it |
| Shift- or Ctrl-click a key | Add it to or remove it from the selection |
| Click empty canvas | Deselect |
| Double-click a legend | Edit its text (Enter or blur commits, Escape cancels) |
| Click a layer | Select it on the canvas; a row group selects all of its keys |
| Ctrl+Z / Ctrl+Shift+Z (or Ctrl+Y) | Undo / redo |

Template pages are read-only. Each slot is painted with the colour of the design key printed in it (its own colour, else its Key Colors theme colour), so with the default design every slot starts white and none of the template files' old colours show. Slots no key uses stay unpainted and get a dashed outline on screen only; the sheet sits on light grey so white slots stay visible. Template pages highlight the slot of each selected design key. Picking a slot in their Layers panel selects the design key printed in it. Switching pages collapses every layer group.

### Position and Layout

Position and Layout act on *artwork groups*: the legends and icons of one key that are in the selection. Selecting a key selects all of its artwork as one group, so a two-legend key such as `!/1` or an icon key such as Caps Lock moves, aligns and resizes as a unit. Angle, flips and Character Fill apply to icons as well; Typography applies to legends only. Several selected keys are each handled within their own key.

- **X / Y** is the top-left corner of the glyph outlines and icon shapes, measured from the key's top-left corner, ignoring rotation and flips.
- **Align** buttons place each group inside its own key. Left and right use an inset of 13 units and top and bottom 8, the insets the design file's own legends most often use (measured with Inter SemiBold).
- **W / H** is the size of the glyph outlines and icon shapes. With proportions locked (the default), changing W or H scales legends' font size and scales icons evenly; unlocked, it stretches them on that axis. The top-left corner stays put.
- **Angle and flips** pivot on the centre of the key, so legends stay on their cap.

Measuring a legend needs its font, so these controls show "…" until the font has loaded. Icons are measured from their shapes and need nothing.

### Fonts

The font picker lists the whole Google Fonts catalogue (about 1,960 families) plus any fonts you upload. It only offers the weights and italics each family really has. Uploads take TTF, OTF or WOFF files; the family, weight and style are read from the file. Variable fonts and WOFF2 are refused, so upload the static weights instead. Uploaded fonts last for the session only.

Each font variant in use is downloaded once as a TrueType file. The same bytes are given to the browser for display and to opentype.js for measuring and export, so the screen and the exported outlines use the same glyphs.

The browser can't get TrueType files from Google directly, so two server routes fetch them:

| Route | Returns |
| --- | --- |
| `GET /api/fonts` | The catalogue: `[family, category, ["400", "700i", …]]` rows |
| `GET /api/fonts/file?family=Inter&weight=600&style=normal` | That instance's `.ttf` (only families, weights and styles in the catalogue; only from `fonts.gstatic.com`) |

So the app needs a Node server (`pnpm start`, not a static export) with outbound access to `fonts.google.com`, `fonts.googleapis.com` and `fonts.gstatic.com`.

### Export

**Export SVG** on a template page downloads `<sheet>-legends.svg`. The template file is copied byte for byte, with three changes (geometry is never touched):

- Each slot rect gets `style="fill:…;stroke:…"` with its design key's colour, or `none` for a spare slot.
- The sheet's sample legend group (R1-R2's placeholder "A") is removed.
- One group, `id="Legends"`, is added before `</svg>`. It holds one sub-group per key (`id="key-r4c02"` and so on), moved into its slot. Every legend is an outlined `<path>` made with opentype.js, and icons are copied as paths with their styles written inline.

Hidden design layers are left out. The export refuses, with a list of problems, if a font can't be loaded or a legend uses a character its font has no glyph for. It never prints placeholder boxes.

## Architecture

```
public/*.svg ──parse once──▶ SvgNode tree ──▶ DesignModel / TemplateModel   (src/lib/svg)
                                                   │
          editor store (Zustand + Immer)           │        slot-map.json
          activePage · theme · overrides ──────────┼──────▶ (design key → slot)
          selection · hiddenIds · history          │
                       │                           ▼
        LeftBar ◀──────┼──────▶ DesignCanvas / TemplateCanvas ──▶ per-key memoised components
        RightBar ◀─────┘
```

### Rules

1. **One source of truth.** `src/store/editor-store.ts` holds `activePage`, `theme`, `overrides`, `selection`, `hiddenIds` and the undo history. Components read it with `useEditorStore(selector)` and change it only through store actions. `page.tsx` composes the panels and holds no editor state.
2. **Pages are state, not routes.** Switching pages is instant and keeps selection and edits.
3. **Undo covers the document only.** `theme` and `overrides` change only through `applyPatch` (or `setOverride`, `updateOverrides` and `setTheme`, which call it). Each call is recorded as Immer patches. Edits that share a coalesce key and follow each other within 500 ms merge into one step, so dragging a colour picker is one undo. A new edit clears the redo stack. Selection, hidden layers, the active page and view options are never in history.
4. **Templates are derived views.** No legend or style data is stored per template. A template page renders the template artwork plus the design's own legend components, moved into slots by `placeOnTemplate()`.
5. **Matching goes only through `src/lib/slot-map.json`.** Never match design keys to slots by label text or by array index. The map is generated by `pnpm audit:svg`, and `src/lib/slot-map.test.ts` fails if it is stale, if a key has no slot, if two keys share a slot, or if a slot is unreferenced. Legitimate exceptions go in `src/lib/slot-map.allowlist.json`, each with a reason.
6. **Parse once, render per key.** SVGs are fetched and parsed once (`use-svg-models.ts`) into plain trees. Canvases render memoised per-key components (`KeyViews.tsx`, `LegendView.tsx`), each subscribed to its own slice of the store, so an edit re-renders only what it touches. SVG strings are never re-injected.
7. **Namespaced classes.** Every inline SVG keeps its stylesheet with prefixed class names: `fp_` for the design preview, `r12_` and `r34_` for the templates.
8. **Layers are page-scoped.** The Layers panel shows the tree of the active page: row groups, keys and legends on the design page; slots, registration marks and base art on template pages.
9. **Strict TypeScript.** No `any`. Shared types live in `src/app/types.ts`.

### Element ids

The SVG files carry no per-key or per-slot ids, so ids are derived. They are stable as long as the artwork is not re-drawn.

| Id | Meaning | Derived from |
| --- | --- | --- |
| `key-rRcCC-iconN` | An icon | Its key, and its position among that key's icons |
| `svg-text-N` | A legend | Position among all `<text>` elements of `FullPreview.svg` (the editor's original scheme) |
| `key-rRcCC` | A key shape | Physical row (top to bottom) and column within it (left to right) |
| `R1-R2:bBcC`, `R3-R4:bBcC` | A template slot | Band (top to bottom) and column of the slot rect on its sheet |

Overrides are keyed by these ids. A legend id takes every override field. An icon id takes the position, size, rotation, flip, fill and opacity fields. A key id takes `fill`, which is the cap colour (and the colour of its template slot).

Slot labels ("R2", "R1-1.25", "ADD", …) are drawn as line work in the templates, so code cannot read them. They are transcribed in `SLOT_LABELS` (`src/lib/svg/template-model.ts`), and `pnpm audit:svg` fails if the transcription stops fitting the files.

### Files

| Path | Contents |
| --- | --- |
| `src/app/page.tsx` | Composition, page-scoped layers, keyboard shortcuts |
| `src/app/components/` | Panels, canvases, per-key views, colour picker |
| `src/store/editor-store.ts` | Editor store and history |
| `src/lib/svg/` | Parsing, geometry, design/template models, slot assignment, placement |
| `src/lib/selection.ts` | Selection resolution, mixed values, legend transforms |
| `src/lib/legend-geometry.ts` | Position, align and resize of legend groups |
| `src/lib/fonts/` | Font catalogue, client font store (Google and uploads), glyph outlines |
| `src/lib/export/export-template.ts` | Template export with outlined legends |
| `src/app/api/fonts/` | Server routes for the Google Fonts catalogue and TrueType files |
| `src/lib/slot-map.json` | Generated design key → slot map (do not edit by hand) |
| `scripts/audit-svgs.ts` | SVG audit and slot-map generator |
| `docs/recon/svg-audit.md` | Generated audit report |

## Changing the artwork

1. Replace the file in `public/`.
2. Run `pnpm audit:svg` and read `docs/recon/svg-audit.md`. If the slot bands changed, update `SLOT_LABELS`.
3. Run `pnpm test`. The slot-map tests report keys without slots, shared slots and unreferenced slots separately.

## Not implemented yet

- **Language, Profile and Sub-legend.** The left panel keeps these choices, but no alternative legend sets or profiles exist yet.
- **Icons, text alignment, underline, the "+" fill button and Add to Cart.** These are shown but disabled or inert.
- **Saving.** The design, and any uploaded fonts, last only for the browser session.
