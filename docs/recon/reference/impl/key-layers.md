# Layers of a key: added text, icons and pictures

This covers gap rows 9 and 10: adding, deleting and reordering the layers of a key, and putting a picture on a key.

**Source.** You asked for it on 2026-11-15, with two screenshots of the reference configurator. They show, for one selected key, a list of its layers (a key row, a text row, an icon row), buttons to add a text or an icon, move a layer up or down and delete it, and for the key an image upload with position, scale and rotation fields, flip and fit buttons. We took only the behaviour from them: a key holds a stack of text, icon and picture layers that can be added, removed, restacked and placed. The data model, the layout, the icons, the wording and every line of code are our own. Nothing was read from the reference's scripts or data for this, and no reference asset is used.

## What we built

- **Model.** The document gained `layers: LayerEdits` (`src/app/types.ts`): per key, the layers added (`added`), the artwork layers deleted (`removed`) and a stacking order once the user changes it (`order`). The artwork file and its parsed model are never changed.
- **Composition.** `composeDesign(artwork, layers)` in `src/lib/layers.ts` returns a design model of the same shape as the parsed artwork. An added text is a `DesignLegend`, an added icon a `DesignIcon` (a Lucide star until another icon is picked), a picture a `DesignImage`. So drawing, measuring, the right panel, saving and export have one code path. A key's layers are `DesignKey.parts`, back to front. Composed keys are cached per key, so an edit re-renders one key.
- **Ids.** Added layers are `key-rRcCC-addN`, numbered up per key. Artwork-derived ids are untouched, which was the reason rows 9 and 10 were marked high-risk.
- **Default stacking.** Pictures at the back, then the artwork's icons and legends, then added text and icons in the order added. The Layers panel lists front to back.
- **Commands** (`layers.ts`), each one undo step: `addLayer` (text is centred by measuring it; the new layer is selected), `removeLayers` (added layers are taken out, artwork layers marked removed, their overrides go with them, the key is selected afterwards), `moveLayer`, `replacePicture`.
- **Tools** (`LayerToolbar.tsx`, next to "Layers"): Add text, Add icon, Add picture, Bring forward, Send backward, Delete layer. Delete and Backspace delete the selected layers. A key selected as a whole keeps its content.
- **Layers panel.** Every key with content is a group of its layers, each with a glyph for what it is. A text layer is named after what it currently says.
- **Pictures** (`src/lib/images/`):
  - `load-picture.ts` decodes every upload with the browser and draws it again: at most 1,600 px on the longer side and 750 kB, stepped down until it fits; JPEG stays JPEG, the rest becomes PNG (or JPEG when opaque and too large as PNG). Camera rotation is applied and metadata is dropped as a side effect of redrawing.
  - `picture-data.ts` reads the format and pixel size from the PNG or JPEG bytes, so a design file cannot claim a type or size its data does not have.
  - Drawn as an `<image>` over its box, cropped by a `<clipPath>` of its key's outline. **Fit** and **Fill** in the right panel's Picture section; X/Y, W/H, angle, flips, opacity and the arrow keys work as for icons.
- **Right panel.** A **Text** field in Typography for the legend's text; the **Picture** section (preview, Add / Replace picture, Fit, Fill).
- **Export** (`export-template.ts`). A key's layers are written back to front. A picture is an `<image>` with its data in `xlink:href`, inside a group clipped to the key's outline; the XLink namespace is declared on the Legends group only when a picture is exported, so an export without pictures is byte for byte what it was.
- **Saving.** Design file version 2 adds `layers`; version 1 files still open. Layers are validated field by field (ids must belong to their key, pictures are checked from their bytes, overrides are checked against what each added layer is).

## Checked

- `pnpm test`: 345 tests, 117 of them new (`layers.test.ts`, `images/*.test.ts`, `design-file.layers.test.ts`, `export-layers.test.ts`, `DesignCanvas.layers.test.tsx`, `RightBar.layers.test.tsx`, `page.layers.test.tsx`, and additions to the store, autosave and shortcut tests).
- In headless Chrome against the production build: added a text, an icon and three pictures; a 4,000 × 2,600 JPEG was stored as 1,600 × 1,040 JPEG (538 kB); a transparent PNG stayed PNG; a JPEG marked "rotate 90°" by its EXIF data was stored upright and without the EXIF segment; a text file was refused with a message; both exported sheets opened as standalone SVGs with the pictures cropped to their keys; a reload restored everything from the autosave; no console errors.

## Limits

- Browser storage holds a few megabytes, so the autosave can fail on a design with many pictures. The app says so; **Save file** always works (up to 40 MB of pictures per design).
- No duplicating a layer, no locking a picture's position.
- Pictures are drawn above the preview's shadow overlay, like legends, so a key filled with a picture looks flat on the design page.

## Added on 2026-11-16

- **Dragging** (`src/app/components/use-layer-drag.ts`). Pressing on a key and moving the pointer moves artwork through the same `dx` / `dy` overrides as the X / Y fields: what is selected on that key, or that key's artwork after selecting it. Shift keeps one axis, Escape cancels, one drag is one undo step (the store's `gesture` option and `revertStep`). Screen pixels are converted by the size the canvas is drawn at.
- **Tall keys on the templates** (`src/lib/svg/template-placement.ts`). Measured from the sheets: only numpad + and numpad Enter are tall (51 × 105), and their slots ("ADD", "Enter", 99 × 45) hold a guide 90.7 long, which is the key's height, not its width. `placeOnTemplate()` now gives each placement a `transform`; for a tall key in a wide slot it includes a quarter turn about the key's centre. The sheet has no mark for the direction, so it is one constant, `TURNED_KEY_ROTATION` (-90: key top at the slot's left end).
- Checked in headless Chrome with a real mouse: a drag of 20 × 15 units wrote exactly `dx: 20, dy: 15` and was one undo step; Shift and Escape behaved as described; pictures with an arrow on both tall keys came out lying along their slots on the template page and in the exported SVG.
