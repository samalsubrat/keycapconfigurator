# Keycap Configurator

## Overview

This is a Next.js 16 App Router application for interactively configuring keyboard keycap SVG artwork. The main experience is a client-side editor with:

- A left panel with undo/redo, settings, a page-scoped layer navigator, and the Pages list.
- A central canvas: the design preview, or a read-only manufacturing template.
- A right panel bound to the selection (position, layout, fill, key colours, typography, pictures, icons).
- Pages for the design and for the R1-R2 and R3-R4 templates. The templates are derived from the design.

README.md documents the architecture rules in full; read it before structural changes.

## Project Structure

- `src/app/page.tsx` - composition of the panels, page-scoped layers, keyboard shortcuts. No editor state.
- `src/store/editor-store.ts` - the single editor store (Zustand + Immer): page, theme, overrides, layer edits, selection, hidden layers, design name, notices, undo history.
- `src/lib/layers.ts` - layers of a key: `composeDesign(artwork, layers)` gives the design as edited (added text/icon/picture layers, removed artwork layers, stacking order), plus the add / delete / restack / replace-picture commands. The artwork model is never mutated.
- `src/lib/images/` - pictures on keys: `load-picture.ts` re-encodes uploads through the browser (size limits, camera rotation applied, metadata dropped); `picture-data.ts` checks stored PNG/JPEG data from its bytes.
- `src/lib/persistence/` - the versioned design file format (`design-file.ts`), localStorage autosave and restore. Bump `DESIGN_FILE_VERSION` and add a `migrate` step when the saved shape changes.
- `src/lib/icons/` - Lucide icons that replace artwork icons (`icon` override): generated catalogue (`pnpm icons:catalog` after upgrading lucide-react; never edit it by hand), search, on-demand loading through `lucide-react/dynamicIconImports`. Screen, picker and export all draw from the same loaded icon data; placement lives in `src/lib/selection.ts` (`iconBox`, `lucidePlacement`).
- `src/lib/keyboard-shortcuts.ts` - editor shortcuts (`commandOf` / `runCommand`); `page.tsx` only wires the listener.
- `docs/recon/reference/` - observation notes on a reference configurator: behaviour and structure only, never its code, assets or data.
- `src/app/components/` - panels, canvases and per-key SVG components.
- `src/app/types.ts` - shared types (`PageId`, `LayerNode`, `ElementStyleOverride`, `SVGTheme`) and row classification.
- `src/lib/svg/` - SVG parsing, geometry, design/template models, slot assignment and placement.
- `src/lib/slot-map.json` - generated design key → template slot map. Never edit it by hand.
- `src/lib/fonts/` - Google Fonts catalogue and uploads; one TrueType file per variant serves display (FontFace), measuring and export (opentype.js 1.3.4; 2.0.0 crashes on Inter's GSUB).
- `src/lib/export/export-template.ts` - template export: original file text plus one outlined `Legends` group.
- `src/app/api/fonts/` - server routes that fetch Google Fonts as TrueType (the app needs a Node server).
- `scripts/audit-svgs.ts` - SVG audit and slot-map generator (`pnpm audit:svg`).
- `public/` - static SVG artwork.
- `src/components/ui/` - reusable shadcn/Radix-style UI primitives.

Use the `@/*` TypeScript alias for imports from `src`.

## Development

Use pnpm:

```bash
pnpm install
pnpm dev
pnpm lint
pnpm test
pnpm build
pnpm audit:svg
```

`pnpm-workspace.yaml` explicitly allows the required dependency build scripts for `msw`, `sharp`, and `unrs-resolver` (and declines `esbuild`). Preserve those approvals when updating dependencies.

## Implementation Conventions

- Keep editor state in the store; change `theme`, `overrides` and `layers` only through store actions, so every edit is undoable.
- Two design models exist: the parsed artwork, and the composed design (artwork plus the document's layer edits). Canvases, panels, shortcuts and export take the composed design; `parseDesign`, autosave restore and `openDesignFile` take the artwork. Never write a field into an override that its element kind does not take (`FIELDS_OF` in `design-file.ts`): a picture has no `fill`.
- A key's content reaches a template slot only through `placeOnTemplate()`'s `transform` (centre on centre, plus a quarter turn for a tall key whose slot lies on its side). The template page and the export must both use it unchanged.
- Canvas dragging (`src/app/components/use-layer-drag.ts`) writes the same `dx` / `dy` overrides as the X / Y fields, as one gesture step (`updateOverrides(..., { coalesceKey, gesture: true })`); a cancelled drag is taken back with `revertStep`.
- A key's layers are `DesignKey.parts`, back to front. Draw and export in that order; the Layers panel lists the reverse.
- Templates are derived views: never store legend or style data per template, and match design keys to slots only through `src/lib/slot-map.json`.
- Render from the parsed SVG tree with memoised per-key components; do not re-inject SVG strings.
- Template slots are painted from the design key colours (never the template files' own colours). Export must keep the template file byte for byte apart from the documented changes (slot paint, sample legend removed, Legends group); the golden-master test in `src/lib/export/export-template.test.ts` enforces it.
- Tests never touch the network: `src/test/setup.ts` disables font fetching and installs generated fixture fonts, and clears localStorage after each test. jsdom has no canvas, so tests that upload pictures install `fixtureCodec` (`src/test/fixture-picture.ts`) with `setPictureCodec`.
- Saved designs are validated field by field on load; never apply a design file or autosave partially.
- Use the shared types in `src/app/types.ts` instead of duplicating shapes.
- Treat derived element ids (`svg-text-N`, `key-rRcCC`, `key-rRcCC-iconN`, `key-rRcCC-addN`, `<sheet>:bBcC`) and row ordering as part of the interaction model; parsing changes must keep them stable.
- Namespace CSS classes for every inline SVG.
- Prefer existing UI primitives in `src/components/ui/` and existing Tailwind/shadcn styling patterns before adding new primitives.
- Keep TypeScript strictness intact and avoid unnecessary type assertions.
- Update metadata in `src/app/layout.tsx` when changing the product identity or page title.

## Validation

Run `pnpm lint` and `pnpm test` for source changes. Run `pnpm build` for changes affecting routing, rendering, SVG processing, dependencies, or production behavior. Run `pnpm audit:svg` after changing any SVG in `public/`.
