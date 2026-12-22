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
| `pnpm icons:catalog` | Regenerates the Lucide icon list after a lucide-react upgrade |
| `pnpm keyboards:generate <cldr>/keyboards` | Regenerates the keyboard layouts from Unicode CLDR data (see Languages and sub-legends) |

`pnpm-workspace.yaml` approves the build scripts of `msw`, `sharp` and `unrs-resolver`, and declines `esbuild`'s (its binary ships prebuilt). Keep these entries when updating dependencies.

## The editor

- **Left panel:** undo/redo, the design name, **Save file** / **Open file** / **Copy share link**, **Language**, **Profile**, **Sub-legend** and **Keycap Units**, **Pages**, and **Layers** for the active page with the layer tools.
- **Centre:** the canvas of the active page, with the **print preflight** badge in its top-left corner.
- **Right panel:** follows the selection, so what was clicked is at the top and nothing needs scrolling to (`RightBar.tsx`). A header names the selection and counts its keycaps; **Done** (or Escape) deselects. Controls show *Mixed* when the selected elements disagree. **Add to Cart** stays at the bottom, whatever the panel shows.
  - *Nothing selected:* the whole keyboard: Colorways, Key Colors, Typography and Position for every legend (family, weight, size, bold, italic, align, X / Y, angle, flips; each key's artwork within its own key, as if every key were selected, but nothing is highlighted; no Text field, since retyping every legend at once would wipe them) and Board picture.
  - *Keys selected:* Key Fill (the caps' colour, with **Use theme colour** to go back), Character Fill, Position, Layout, then Typography, Icons and Picture where they apply. The whole-keyboard settings are hidden, since they would change every key.
  - *A layer selected on its own:* its own section first: an icon opens with the icon picker, a picture with Picture, a legend with Character Fill and Typography.
  - *The board picture selected* (from its layer): its controls only.

Design page interactions:

| Action | Result |
| --- | --- |
| Click a key | Select it |
| Shift- or Ctrl-click a key | Add it to or remove it from the selection |
| Click empty canvas, on the board or anywhere around it | Deselect |
| Drag across empty canvas | Select every key the box touches (Shift, Ctrl or Cmd adds them to the selection; Escape puts the earlier selection back) |
| **Previous Versions** menu (beside Select) | **Start over…** clears every change (colours, legends, added layers, pictures, Language and Sub-legend, profile, board picture) after confirmation, as one undo step. The design keeps its name. When the keyboard is at its defaults, **Start over…** is disabled. **Recent versions** still lists the last 3 saved versions, newest first. Clicking one opens it as one undo step. **Save this version** keeps the design as it is now |
| **Select** menu (top-left of the canvas) | Select a group at once: all keys, a colour group (alphas, modifiers, accents, navigation), a row, a size, or the keys of the same size or colour group as the selection. Each shows how many keycaps it selects; Shift-click adds |
| Scroll wheel (or trackpad pinch) | Zoom in or out around the pointer, from fit (100 %) to 800 %. The **− 100 % +** control in the corner zooms by steps; clicking the percentage fits the board again |
| **Zoom** beside Pan | Click the keyboard to zoom in around the pointer. Alt-click to zoom out. Click **Zoom** again to resume editing, or click the percentage to fit and resume editing |
| **Pan** beside the zoom controls | Zoom in, turn on **Pan**, then drag anywhere to move the view without moving artwork. Turn it off to resume editing. Returning to 100% turns it off automatically |
| Space + drag, middle-button drag, or horizontal trackpad scroll | Pan while zoomed in without switching tools. The board always stays under the middle of the view |
| Drag on a key | Move artwork: what is selected on that key (the key's whole artwork, or just the selected layers), or, on a key outside the selection, that key's artwork after selecting it. It snaps to the key's centre and Align insets, with a pink guide while it holds (see Snapping); Alt turns snapping off. Shift keeps the move on one axis; Escape cancels it. One drag is one undo step. While the board picture is selected, a drag on any key moves the board picture instead |
| Double-click a legend | Edit its text (Enter or blur commits, Escape cancels) |
| Double-click an icon or a picture | Select that one layer |
| Click a layer | Select it on the canvas; a row group selects all of its keys, a key's group the key, a layer inside it that layer |
| Ctrl+Z / Ctrl+Shift+Z (or Ctrl+Y) | Undo / redo |
| Arrow keys (Shift: ×10) | Move the selected legends, icons and pictures, or the selected board picture, 1 (or 10) units; holding a key is one undo step |
| Delete or Backspace | Delete the selected layers (a key selected as a whole keeps its content), or the selected board picture |
| Ctrl+A | Select every key |
| Escape | Deselect |

**Snapping.** While artwork is dragged, the artwork of the key under the pointer snaps when it comes within 6 screen pixels of one of that key's lines: its left edge to the left Align inset, its centre to the key's centre, its right edge to the right inset, and vertically the Align lines within the keycap's top face (`src/lib/snapping.ts`). It lands exactly where the Align buttons would put it. Other selected keys' artwork moves by the same amount. The board picture snaps its edges and centre to the board's. Snapping needs the legend's font, so it starts once the font has loaded.

Shortcuts are ignored while a text field or a widget that uses arrow keys (slider, list, menu) has focus. Ctrl also means Cmd. They are defined in `src/lib/keyboard-shortcuts.ts`.

### Layers of a key

Each key is a group of layers, as in a drawing program: its legends and icons from the artwork, and whatever is added to it. The tools next to **Layers** work on the design page, each as one undo step:

| Tool | Does |
| --- | --- |
| Add text | Adds a text layer ("Text", 14 units, the theme font) centred on the selected key |
| Add icon | Adds an icon layer (a Lucide star, 16 units) centred on the key; pick another icon in **Icons** |
| Add picture | Adds an uploaded picture, fitted inside the key, behind its other layers |
| Bring forward / Send backward | Moves the selected layer one step in its key's stack |
| Delete layer | Deletes the selected layers; this works for the artwork's own legends and icons too |

Adding needs exactly one key selected (the key, or layers of it); the new layer is then selected. The panel lists a key's layers front to back, so the first row is painted last. A key holds at most 20 added layers.

An added text is a legend like any other: Position, Layout, Character Fill and Typography apply, the **Text** field in Typography (or a double-click on the canvas) changes what it says, and it is outlined on export. An added icon is an icon like any other. Nothing in the artwork file changes: the document stores, per key, the layers added, the artwork layers removed and the stacking order (`LayerEdits` in `src/app/types.ts`), and `composeDesign()` in `src/lib/layers.ts` applies that to the parsed artwork. The canvas, the panels, the template pages and the export all work on the composed design.

### Print preflight

The badge in the canvas's top-left corner checks the design for what would print badly, a quarter of a second after each change (`src/lib/preflight.ts`). It reads **Print-ready**, **N to check before printing** (warnings) or **N print problems** (errors, which the export refuses). Clicking it lists the issues; clicking an issue selects the legend, icon or picture it is about.

| Check | Severity | When |
| --- | --- | --- |
| Missing glyph | Problem | A legend's font has no glyph for one of its characters |
| Font unavailable | Problem | A legend's font failed to load |
| Off the keycap top | Warning | A legend or icon reaches more than 0.5 units past its key's top face (see Keycap tops), measured on the outlines with rotation and flips |
| Low contrast | Warning | A legend or icon, with its opacity, stands out less than 3:1 (WCAG) from its cap. Keys with a picture or the board picture under them are skipped |
| Low resolution | Warning | A picture or the board picture prints below 150 dpi |

Resolution is real print resolution: the templates are A3 sheets at 72 units to the inch (1190.55 × 841.89), and keys reach them unscaled, so a design unit is a printed point. Hidden keys and layers are not checked, as they are not exported. Legends whose font (or the text shaper) is still loading are counted as waiting, not passed.

### Colorways

**Colorways**, above Key Colors in the right panel (with nothing selected), apply a whole scheme in one undo step (`src/lib/colorways.ts`): the four Key Colors and the colour of every legend and icon. Eight schemes are built in (Arctic, Midnight, Retro, Sakura, Matcha, Carbon, Ocean, Sunset), and **Shuffle** makes a new one: light or dark caps in one hue with an accent from across the colour wheel.

Every legend colour a colorway gives reads on its cap at 4.5:1 or more (WCAG AA). Keys in a theme group take that group's legend colour; a key given its own cap colour keeps it, and its legends take whichever of the colorway's legend colours reads best on it, else black or white (one of which always reaches 4.5:1). Pictures keep their colours. A test checks every built-in scheme and 500 shuffles. While the board picture is shown it covers the caps, so the section is titled **Colorways: legend colours** and says that a colorway then changes only the legend and icon colours.

### Pictures

A picture is a layer of its key. **Add picture** (in the layer tools or the right panel's **Picture** section) takes PNG, JPEG or WebP files:

- Every upload is decoded and drawn again by the browser, never stored as it came. That applies the rotation a camera recorded and drops metadata such as GPS position.
- A stored picture is at most 1,600 pixels on its longer side and 750 kB. Larger uploads are scaled down, in steps, until they fit. JPEGs stay JPEG; anything else is stored as PNG, or as JPEG when it has no transparency and would be too large as PNG.
- The picture is cropped to its key's outline, on screen and in the export. **Fit** shows the whole picture inside the key (where it starts); **Fill** covers the key and lets the outline crop the rest.
- Position, Layout (X/Y, W/H), angle, flips, the arrow keys and the opacity field work on a picture. It has no colour, so Character Fill's colour is not applied to it.
- With a picture layer selected on its own, the button becomes **Replace picture**; the placement is kept. The bin button beside it deletes the selected pictures (with a key selected, its pictures), as one undo step.

Pictures are saved inside the design (file and autosave) as data. A browser keeps only a few megabytes per site, so a design with many pictures can outgrow the autosave; the app then says so, and **Save file** still holds everything. One design holds up to 40 MB of pictures on keys.

### Board picture

One picture can be laid over the whole keyboard, so a single artwork wraps the set. **Add board picture** in the right panel's **Board picture** section takes PNG, JPEG or WebP files, read as pictures on keys are (decoded and drawn again, rotation applied, metadata dropped), but larger: at most 4,096 pixels on the longer side and 3 MB (`BOARD_PICTURE_LIMITS`; `src/lib/board-picture.ts`), so that the autosave, which a browser limits to about 5 MB per site, still holds the design. Larger uploads, up to 40 MB, are scaled down until they fit; an opaque picture too large as PNG is stored as JPEG.

- It starts covering the area the keys cover, centred. **Fit** shows the whole picture over the board instead; **Fill** covers the board again. **X / Y** move it, measured from the top-left corner of the keys; **W / H** resize it, always in proportion; the **%** field sets its opacity. **Replace board picture** puts another picture in its place, covering the board, with the same opacity; the bin button removes it. Each of these is one undo step.
- Every key shows the part of the picture under it, cropped to the key's outline, behind the key's own legends, icons and pictures. The gaps between keys show nothing.
- The **Board picture** layer, under **Keycap tops** in the design page's Layers while there is a picture, shows or hides it everywhere (the template pages and the export too). Clicking it selects the board picture: all of it then shows faintly, past the keys too, with a dashed outline; a drag on any key moves it (snapping to the board's edges and centre; Alt turns that off; Escape cancels), the arrow keys nudge it and Delete removes it. Clicking a key selects the key again.
- The template pages carry each key's part into the key's slot with the rest of its content (turned with it, for the two tall keys), so every slot shows its own piece.
- The export cuts the picture into one piece per key: the whole pixels under the key's box, at the picture's own resolution and as PNG, so the cut loses nothing (a JPEG is not compressed a second time). Each piece is embedded as that key's `<image>` and cropped to its outline by the same `<clipPath>` as its pictures.

On screen each canvas holds the picture once (an `<image>` in its `<defs>`) and every key shows it through a `<use>`, so the data is not repeated for every key.

### Saving

The design (its name, Key Colors theme, Language and Sub-legend, keycap **Profile**, board picture, every override, and the layers added, removed or reordered, with their pictures) is **autosaved** in this browser half a second after each change, and also when the tab is hidden or closed. It comes back on the next visit. Restoring is not an undo step.

**Save file** downloads the same data as a JSON design file. **Open file** loads one as a single undo step. Both use one versioned format (`src/lib/persistence/design-file.ts`):

- A file is checked field by field. A file that is not a design, comes from a newer version, or has an invalid value is refused whole.
- Edits for elements the artwork no longer has are left out, and the app says how many.
- A picture is accepted only if its data really is a PNG or JPEG of the size it claims, within the limits above.
- The format has a version (5: `fonts`; 4: `profile` and `boardPicture`). Version 1 files (from before layers could be added), version 2 files (from before Language and Sub-legend), version 3 files (from before the profile and the board picture; they open as Cherry with no board picture) and version 4 files (from before fonts were saved) still open.
- A Language or Sub-legend layout this version of the app does not have is switched off, and the app says so. A profile it does not have becomes Cherry, likewise.
- The board picture is checked like any picture, against its own limits.
- An autosave that cannot be read is kept aside under `keycap-configurator:design:unreadable` rather than overwritten.

Selection, hidden layers and the active page are not saved.

**Recent versions** (`src/lib/persistence/versions.ts`) keep the last 3 versions of the design in this browser's IndexedDB, not in the localStorage autosave (which has only a few megabytes; versions keep their pictures and fonts). A version is recorded on **Save file** and **Save this version**, and, so nothing is lost by accident, just before **Start over** and before opening a design file or a share link over the current design. A blank design is not recorded, and saving a design already kept only brings it to the top. Opening a version goes through the same checks as a design file. Where IndexedDB is unavailable, versions last for the session.

**Copy share link** copies a link that opens this design anywhere (`src/lib/persistence/share-link.ts`). The design file is compressed (deflate) into the link's fragment, `#design=…`, which browsers never send to a server, so the design stays between the people who have the link. Opening it goes through the same checks as opening a file, as one undo step over the design that was open; the fragment is then taken out of the address bar. Pictures are left out of links (they would make them megabytes long), with their edits, and the app says how many; **Save file** keeps them. A link that was cut short, or unpacks to more than 4 MB, is refused. Where the browser does not allow copying, the link is put in the address bar to copy from there.

**Profile** (Cherry, OEM, DSA, XDA, MDA; `src/lib/profiles.ts`) is part of the document: each change is one undo step, and it is autosaved and written to design files as `"profile": "cherry"` and so on.

**Keycap tops.** On the design page every key shows the top face of its keycap, the area legends are printed on, as a rounded outline: dark on light caps, light on dark ones. Its size is read from the templates, which draw each cap's top around its slot (37.3 units tall, 32 wide for 1u and wider for wider keys, corners rounded 2.8), and drawn 2 units bigger on every side (`TOP_FACE_GROW`; `src/lib/svg/key-tops.ts`). It is painted above the keys' legends, icons and pictures, so its edge shows over artwork that runs past it; only the selection outlines are above it. It is centred across the key and sits nearer its top edge, as a keycap's top does: a fifth of the free height above it, the rest below (`TOP_FACE_RAISE`). The templates' own guides are no help for the position: they sit up to about 4 units off their slot's centre, in all directions. The **Keycap tops** layer, first in the design page's Layers, shows or hides them all; clicking it selects nothing. It is a guide only: not saved, not an undo step, never exported.

**Tall keys.** The numpad + and numpad Enter are 1 × 2u, and their slots on R1-R2 ("ADD" and "Enter") are drawn lying down: the slot's guide is as long as the key is tall. Their content is therefore turned a quarter turn about the key's centre as it is carried into the slot, on the template page and in the export alike, so legends, icons and pictures (with their crop) lie along the slot. The sheet does not show which way such a key lies. The app turns it anticlockwise, which puts the key's top at the slot's left end; `TURNED_KEY_ROTATION` in `src/lib/svg/template-placement.ts` is the one place to change that. Which keys are turned is worked out from the shapes (a tall key in a wide slot), not listed by hand.

Template pages are read-only. Each slot is painted with the colour of the design key printed in it (its own colour, else its Key Colors theme colour), so with the default design every slot starts white and none of the template files' old colours show. Slots no key uses stay unpainted and get a dashed outline on screen only; the sheet sits on light grey so white slots stay visible. Template pages highlight the slot of each selected design key. Picking a slot in their Layers panel selects the design key printed in it. Switching pages collapses every layer group.

### Position and Layout

Position and Layout act on *artwork groups*: the legends, icons and pictures of one key that are in the selection. Selecting a key selects all of its artwork as one group, so a two-legend key such as `!/1` or an icon key such as Caps Lock moves, aligns and resizes as a unit. Angle, flips and Character Fill apply to icons as well (a picture takes the angle, flips and opacity); Typography applies to legends only. Several selected keys are each handled within their own key.

- **X / Y** is the top-left corner of the glyph outlines and icon shapes, measured from the key's top-left corner, ignoring rotation and flips.
- **Align** buttons place each group inside its own key. All six (left, centre, right, top, middle, bottom) are in Position for every selection, text, icons and pictures alike; there is no second set in Typography. Left and right use an inset of 13 units and top 8, the insets the design file's own legends most often use (measured with Inter SemiBold). Down the key they work within the keycap's top face (see Keycap tops), where legends print: it sits nearer the key's top edge, so **vertical centre** is the face's centre, and **bottom** leaves as much room below the legend inside the face as top leaves above it. Measured on the whole key outline instead, the centre came out about 3 units low and the bottom on the face's edge. Snapping uses the same lines (`alignLines` in `src/lib/legend-geometry.ts`).
- **W / H** is the size of the glyph outlines and icon shapes. With proportions locked (the default), changing W or H scales legends' font size and scales icons and pictures evenly; unlocked, it stretches them on that axis. The top-left corner stays put.
- **Angle and flips** pivot on the centre of the key, so legends stay on their cap.

Measuring a legend needs its font, so these controls show "…" until the font has loaded. Icons are measured from their shapes and need nothing.

### Icons

Any icon can be changed to a [Lucide](https://lucide.dev) icon (ISC licence, through the `lucide-react` dependency): the artwork's own (Caps Lock, Shift, Tab, Enter, Backspace, the arrows) and the icon layers added to keys. Select the key or the icon, then pick from the **Icons** section of the right panel:

- The grid lists all of Lucide's icons, about 1,670, with keycap-friendly ones first. Searching matches names and Lucide's alias names.
- A pick applies to every selected icon as one undo step.
- **Original** goes back to the design file's artwork, or to the star an added icon started as.
- *Mixed* means the selected icons differ.

A replacement is placed where the original was. Lucide draws on a 24-unit grid with a 20-unit live area. That live area is drawn as a square centred on the original artwork, as wide as the artwork's longer side. Position, Align, W/H, angle, flips, colour and opacity then work on the new icon as they did on the old one, and the edits made before the swap are kept.

Each icon's shape data is loaded on demand from lucide-react's per-icon modules (`src/lib/icons/lucide.ts`), so the set never sits in the main bundle. The same data draws the picker, the canvas, the template pages and the export. In the export, a replaced icon is written as Lucide's own stroked shapes: 2-unit round strokes in the icon colour, scaled with the icon. They are strokes, not outlines, because they need no font.

`src/lib/icons/lucide-catalog.json` lists the canonical icon names and aliases of the installed lucide-react, so each glyph is shown once. After upgrading lucide-react, run `pnpm icons:catalog`. A test fails while the list is stale.

### Languages and sub-legends

**Language** changes the main legends of the 47 keys that type characters (number row, the three letter rows, the backslash key) to another keyboard layout's characters, in the same places: German puts Z on the Y key and ß, Ü, Ö, Ä on their keys; Hindi puts its InScript Devanagari on every key. **Sub-legend** adds a smaller second legend on the same keys, in another layout, against the key's bottom-right corner. Both pickers list every layout, about 365, in 149 languages and 42 scripts, and search by language, layout name or script (typing "Devanagari" finds Hindi, Marathi and Nepali). Each change is one undo step and is saved with the design. "English (US) — as drawn" and "None" turn them off.

- **Where the layouts come from.** The Unicode CLDR keyboard data (release 43, Windows, macOS and ChromeOS layouts; `src/lib/keyboard/cldr-layouts.json`, under the Unicode License in `src/lib/keyboard/UNICODE-LICENSE.txt`). CLDR has no kana, Hangul or Chinese input layouts, so Japanese kana (JIS X 6002), Korean Dubeolsik (KS X 5002), Zhuyin and Cangjie are entered by hand from those standards (`standard-layouts.ts`). To update: `git clone --depth 1 --filter=blob:none --sparse -b release-43 https://github.com/unicode-org/cldr.git && git -C cldr sparse-checkout set keyboards`, then `pnpm keyboards:generate cldr/keyboards` (it also reads the Google Fonts catalogue for the script fonts).
- **What a key prints.** A letter whose shifted form is its capital prints the capital alone; two different characters print as two lines, shifted above unshifted; a key drawn with two lines (!/1) keeps them. A vowel sign or other combining mark on its own is printed on a dotted circle (◌ौ); a Latin dead-key accent prints as the accent (´ ^ ¨). A sub-legend leaves out what the key's main legends already show, so a Hindi sub-legend on the 1 key shows only ऍ.
- **Fonts.** Latin, Cyrillic and Greek are drawn in the theme font. Every other script starts in a Google Fonts family for it (Noto Sans Devanagari, Noto Sans JP, …), at the weight nearest the theme's; it loads from Google like any font. Typography can change it. While text in such a script is selected, the font picker lists only the families that have its script ("63 fonts with Devanagari"); **Show all fonts** lifts that.
- **Placement.** A sub-legend is 10 units tall and ends 13 units in from the key's right edge, with its baseline 11 units above the bottom edge (higher for scripts with marks below the line), which keeps it inside the printable area of the R1-R2 slots.
- **Editing.** A sub-legend is a layer of its key (`key-rRcCC-sub`, listed as "ち · sub-legend"): it can be selected, dragged, aligned, resized, restyled, retyped in the **Text** field and deleted. Its edits are kept while sub-legends are off or set to another layout, and a deleted one stays deleted. The main legends keep their own ids, so their edits, including typed text, apply over any language.

Some scripts are shaped: their glyphs change with their neighbours (Devanagari conjuncts such as क्ष, vowel signs that move before their consonant, Arabic joining, Thai, Khmer and Myanmar marks). The browser shapes them with HarfBuzz. Measuring and the export do the same with HarfBuzz compiled to WebAssembly (the `harfbuzzjs` package), from the same font file, so their outlines match the screen. It is loaded when such text is first selected or exported, from `public/vendor/harfbuzzjs/` (copied from `node_modules/harfbuzzjs/dist`; a test fails if the copy is stale, so copy the three files again after upgrading). Text that needs no shaping is still drawn by opentype.js as before.

### Fonts

The font picker lists the whole Google Fonts catalogue (about 1,960 families) plus any fonts you upload. It only offers the weights and italics each family really has. Uploads take TTF, OTF or WOFF files; the family, weight and style are read from the file. Variable fonts and WOFF2 are refused, so upload the static weights instead.

Uploaded fonts are **saved with the design** (the autosave, design files; format version 5): every uploaded variant of each family the design uses (the theme font and any legend's font), as the font file's own bytes. Opening or restoring the design adds them back as uploads before its legends draw. A saved font is checked like an upload, by reading its own tables, and must be the variant it claims to be. A design saves at most 16 font files, each at most 8 MB; larger files (some CJK fonts) are left out and have to be uploaded again. Share links leave fonts out, like pictures. Only upload fonts whose licence lets you embed them in files you share.

A few legends in the artwork are kerned by splitting a word into tspans at absolute positions: Scroll, Control, Print, Alt, Fn, PgUp and PgDn. Those positions only fit the file's own font and size. So a piece that continues its line is drawn from where the previous piece ends, keeping its own letter spacing, both on screen and in the export. With Inter SemiBold at 10 px this lands within 0.1 units of the file. In any other font, style or size, the word stays whole instead of showing gaps such as "Sc roll".

Each font variant in use is downloaded once as a TrueType file. The same bytes are given to the browser for display and to opentype.js for measuring and export, so the screen and the exported outlines use the same glyphs.

The browser can't get TrueType files from Google directly, so two server routes fetch them:

| Route | Returns |
| --- | --- |
| `GET /api/fonts` | The catalogue: `[family, category, ["400", "700i", …], ["latin", "devanagari", …]]` rows (the last: the scripts it covers) |
| `GET /api/fonts/file?family=Inter&weight=600&style=normal` | That instance's `.ttf` (only families, weights and styles in the catalogue; only from `fonts.gstatic.com`) |

So the app needs a Node server (`pnpm start`, not a static export) with outbound access to `fonts.google.com`, `fonts.googleapis.com` and `fonts.gstatic.com`.

### Export

**Export SVG** on a template page downloads `<sheet>-legends.svg`. The template file is copied byte for byte, with three changes (geometry is never touched):

- Each slot rect gets `style="fill:…;stroke:…"` with its design key's colour, or `none` for a spare slot.
- The sheet's sample legend group (R1-R2's placeholder "A") is removed.
- One group, `id="Legends"`, is added before `</svg>`. It holds one sub-group per key (`id="key-r4c02"` and so on), moved into its slot (and turned with it, for the two tall keys; see Tall keys above). Every legend is an outlined `<path>` made with opentype.js, and icons are copied as paths with their styles written inline. A key's layers are written back to front, as they are painted on screen. A picture is an `<image>` holding its PNG or JPEG data (`xlink:href`, the form every SVG tool reads; the namespace is declared on the Legends group, and only when a picture is exported), inside a group cropped by a `<clipPath>` of its key's outline. The key's piece of the board picture (`id="key-r4c02-board"`) is written the same way, behind its layers.

Hidden design layers are left out (a hidden board picture too). Sub-legends are outlined like every legend, and shaped text (see Languages and sub-legends) is outlined from HarfBuzz's glyphs. The export refuses, with a list of problems, if a font or the text shaper can't be loaded or a legend uses a character its font has no glyph for. It never prints placeholder boxes.

## Architecture

```
public/*.svg ──parse once──▶ SvgNode tree ──▶ DesignModel / TemplateModel   (src/lib/svg)
                                                   │
          editor store (Zustand + Immer)           │        slot-map.json
          activePage · theme · overrides ──────────┼──────▶ (design key → slot)
          layers · selection · hiddenIds · history │   composeDesign(artwork, layers)
                       │                           ▼
        LeftBar ◀──────┼──────▶ DesignCanvas / TemplateCanvas ──▶ per-key memoised components
        RightBar ◀─────┘
```

### Rules

1. **One source of truth.** `src/store/editor-store.ts` holds `activePage`, `theme`, `overrides`, `selection`, `hiddenIds`, `designName`, `notice` and the undo history. Components read it with `useEditorStore(selector)` and change it only through store actions. `page.tsx` composes the panels and holds no editor state.
2. **Pages are state, not routes.** Switching pages is instant and keeps selection and edits.
3. **Undo covers the document only.** `theme`, `overrides`, `layers`, `keyboard`, `profile` and `boardPicture` change only through `applyPatch` (or `setOverride`, `updateOverrides` and `setTheme`, which call it). Each call is recorded as Immer patches. Edits that share a coalesce key and follow each other within 500 ms merge into one step, so dragging a colour picker is one undo. A new edit clears the redo stack. Opening a design file is one step (`importDesign`); restoring the autosave starts a fresh history (`restoreDesign`). Selection, hidden layers, the active page, the design name and view options are never in history.
4. **Templates are derived views.** No legend or style data is stored per template. A template page renders the template artwork plus the design's own layer components, carried into slots by `placeOnTemplate()`, whose `transform` the template page and the export both use.
5. **Matching goes only through `src/lib/slot-map.json`.** Never match design keys to slots by label text or by array index. The map is generated by `pnpm audit:svg`, and `src/lib/slot-map.test.ts` fails if it is stale, if a key has no slot, if two keys share a slot, or if a slot is unreferenced. Legitimate exceptions go in `src/lib/slot-map.allowlist.json`, each with a reason.
6. **Parse once, render per key.** SVGs are fetched and parsed once (`use-svg-models.ts`) into plain trees. Canvases render memoised per-key components (`KeyViews.tsx`, `LegendView.tsx`), each subscribed to its own slice of the store, so an edit re-renders only what it touches. SVG strings are never re-injected.
7. **Namespaced classes.** Every inline SVG keeps its stylesheet with prefixed class names: `fp_` for the design preview, `r12_` and `r34_` for the templates.
8. **Layers are page-scoped.** The Layers panel shows the tree of the active page: row groups, keys and each key's layers on the design page; slots, registration marks and base art on template pages.
9. **The artwork is never edited; layer changes are composed onto it.** `layers` records what the user added to, removed from or reordered on each key. `composeDesign()` gives a design model of the same shape as the parsed artwork, in which an added text is a legend and an added icon is an icon, so there is one code path for drawing, measuring, saving and exporting. Untouched keys keep their objects, so a layer edit re-renders one key. Code that validates or restores a saved design takes the parsed artwork; everything else takes the composed design.
10. **Strict TypeScript.** No `any`. Shared types live in `src/app/types.ts`.

### Element ids

The SVG files carry no per-key or per-slot ids, so ids are derived. They are stable as long as the artwork is not re-drawn.

| Id | Meaning | Derived from |
| --- | --- | --- |
| `key-rRcCC-iconN` | An icon | Its key, and its position among that key's icons |
| `key-rRcCC-addN` | A layer added to a key (text, icon or picture) | Its key, and a number counted up per key; what it is is stored with it |
| `key-rRcCC-sub` | A key's sub-legend | Its key (only the 47 keys that type characters have one) |
| `svg-text-N` | A legend | Position among all `<text>` elements of `FullPreview.svg` (the editor's original scheme) |
| `key-rRcCC` | A key shape | Physical row (top to bottom) and column within it (left to right) |
| `R1-R2:bBcC`, `R3-R4:bBcC` | A template slot | Band (top to bottom) and column of the slot rect on its sheet |

Overrides are keyed by these ids. A legend id takes every override field. An icon id takes `icon` (a Lucide name replacing its artwork) and the position, size, rotation, flip, fill and opacity fields. A key id takes `fill`, which is the cap colour (and the colour of its template slot). An added layer takes the fields of what it is: a text those of a legend, an icon those of an icon, a picture the position, size, rotation, flip and opacity fields.

Slot labels ("R2", "R1-1.25", "ADD", …) are drawn as line work in the templates, so code cannot read them. They are transcribed in `SLOT_LABELS` (`src/lib/svg/template-model.ts`), and `pnpm audit:svg` fails if the transcription stops fitting the files.

### Files

| Path | Contents |
| --- | --- |
| `src/app/page.tsx` | Composition, page-scoped layers, keyboard shortcuts |
| `src/app/components/` | Panels, canvases, per-key views, colour picker; canvas zoom and pan (`use-canvas-zoom.ts`) and artwork dragging (`use-layer-drag.ts`) |
| `src/store/editor-store.ts` | Editor store and history |
| `src/lib/svg/` | Parsing, geometry, design/template models, slot assignment, placement, keycap tops |
| `src/lib/selection.ts` | Selection resolution, mixed values, legend transforms |
| `src/lib/legend-geometry.ts` | Position, align and resize of artwork groups; Fit and Fill of pictures |
| `src/lib/layers.ts` | Layers of a key: composing the edited design, add, delete, restack, replace picture |
| `src/lib/board-picture.ts` | The board picture: placing it, its part under each key, its commands, cutting it per key for the export |
| `src/lib/profiles.ts` | Keycap profiles |
| `src/lib/preflight.ts` | Print preflight checks |
| `src/lib/colorways.ts` | Colorways, shuffling, WCAG contrast |
| `src/lib/images/` | Pictures: reading uploads into stored PNG/JPEG data, and checking stored data |
| `src/lib/keyboard-shortcuts.ts` | Shortcut mapping and commands |
| `src/lib/persistence/` | Design file format, autosave and restore, share links |
| `src/lib/icons/` | Lucide catalogue, search, on-demand loading of icon shapes |
| `src/lib/keyboard/` | Keyboard layouts (generated CLDR data and the standard CJK ones), key positions of the board, Language and Sub-legend applied to the artwork |
| `scripts/keyboard-layouts.ts` | Regenerates `src/lib/keyboard/cldr-layouts.json` (`pnpm keyboards:generate`) |
| `src/lib/fonts/shaping.ts`, `public/vendor/harfbuzzjs/` | Text shaping with HarfBuzz for complex scripts |
| `scripts/lucide-catalog.ts` | Regenerates `src/lib/icons/lucide-catalog.json` (`pnpm icons:catalog`) |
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

- **Profile does not change the artwork.** The choice is saved with the design, but the artwork and the manufacturing templates exist for one profile only, so every profile is drawn and printed the same. Each further profile needs its own design and template SVGs (keycap sizes, top faces and slot layout differ by profile); with those in `public/`, the parsing, slot map and export work as they do now.
- **Languages without a keyboard layout.** The Language and Sub-legend pickers offer the languages that have a keyboard layout (CLDR plus the four standard ones). Google Fonts publishes no list of the languages its fonts cover, only scripts, so a language without a layout has nothing to put on the keys; its script's fonts are still in the font picker.
- **The Language setting changes the 47 character keys only.** Esc, Tab, Shift, Ctrl and the other named keys keep their English legends.
- **Underline, the "+" fill button and Add to Cart.** These are shown but disabled or inert.
- **Resizing or rotating with the mouse, duplicating a layer, and locking a picture's position.** Size and angle are set in the right panel.
- **Pictures in the preview cover the cap's shading.** They are drawn above the preview's shadow overlay, like legends, so a key filled with a picture looks flat on the design page.
- **Sharing by link and pricing.** See `docs/recon/reference/GAP_ANALYSIS.md` for what each needs.
