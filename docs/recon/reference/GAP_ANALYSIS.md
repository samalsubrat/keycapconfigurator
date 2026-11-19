# Gap analysis: our app vs the reference configurator (Phase R4)

**Sources.** The reference side comes from [BEHAVIOR_SPEC.md](BEHAVIOR_SPEC.md); B and E numbers refer to its rows. Most reference rows are "the control exists"; behaviour is UNKNOWN (see the coverage warning there). The checks of our own app come from reading the code as of commit `8d776e2`.

**Ratings.** Status is one of done, partial, missing or differs. Effort: S is under half a day, M a day or two, L more. Value and risk are high, medium or low (H / M / L).

## Table

| # | Behaviour | Reference | Ours | Status | Effort | Value | Risk |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Autosave and restore after reload | INFERRED (IndexedDB, E8) | Nothing persists; a reload loses the design (README, "Not implemented yet") | missing | M | H | L |
| 2 | Download or open a design file | OBSERVED controls (Import, Save, E4) | None | missing | M | H | L |
| 3 | A versioned design format, so old saves keep loading | UNKNOWN | None | missing | S (with 1–2) | H | L |
| 4 | Shareable link | OBSERVED (Share, server shared designs, E4, E6) | None. A server-side store is out of scope without a backend; a self-contained URL is possible | missing | M | M | M (URL length) |
| 5 | Undo/redo buttons and shortcuts | OBSERVED buttons (E1); shortcuts UNKNOWN | Buttons, plus Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y | done | — | — | — |
| 6 | Escape to deselect | UNKNOWN | Clicking empty canvas only | missing | S | M | L |
| 7 | Select all (Ctrl+A) | UNKNOWN | None | missing | S | M | L |
| 8 | Arrow-key nudge (Shift for a bigger step) | UNKNOWN | None; X/Y fields only | missing | S | H | L |
| 9 | Delete or duplicate a legend | OBSERVED (C3) | Any layer can be deleted, as an undo step (README, "Layers of a key"). Duplicating is not built | partial | S for duplicating | L | L |
| 10 | Add text or icon layers; change icons; reorder layers; a picture on a key | OBSERVED (C3); your screenshots of 2026-11-15 | Done, built independently: text, icon and picture layers per key, restacking, Fit / Fill, Lucide icons ([impl/icon-replacement.md](impl/icon-replacement.md), [impl/key-layers.md](impl/key-layers.md)). Added layers have their own ids (`key-rRcCC-addN`), so artwork-derived ids are untouched. Locking a picture's position is not built | done | — | — | — |
| 11 | Numeric transform, rotate, flip, align | OBSERVED (C4) | X/Y, W/H, angle, flips, six align buttons | done | — | — | — |
| 12 | Rotate 45° in one step | OBSERVED (C4) | Typed angle only | partial | S | L | L |
| 13 | Copy and paste transform values | OBSERVED (C5) | None | missing | S | M | L |
| 14 | Snapping and alignment guides while dragging | UNKNOWN | Dragging on the canvas moves artwork (Shift: one axis, Escape: cancel). No snapping or guides | partial | M | M | M |
| 15 | Mixed values in a multi-selection | UNKNOWN | Shows *Mixed* (README) | done | — | — | — |
| 16 | Apply a style to a whole row | UNKNOWN | Selecting a row group in Layers selects all its keys, then edits apply to all | done | — | — | — |
| 17 | Colour from a named palette with ΔE matching | OBSERVED (D1–D3) | Free hex picker | differs | M | M | Needs **our own** palette data; none exists. Must not reuse theirs |
| 18 | Font loading, with fallback and an error state | Own WOFF2 route (B4) | Google Fonts plus uploads; "…" while loading; export refuses if a font is missing (README, Fonts) | done | — | — | — |
| 19 | Loading and error states for the artwork | UNKNOWN | Plain "Loading SVG..." and "Error: …" text in `MainArea.tsx` | partial | S | L | L |
| 20 | Collapsible panels and a mobile layout | Collapsible dock (A3); mobile UNKNOWN | Fixed-width side panels; no small-screen layout | missing | L | M | M |
| 21 | Accessibility: keyboard operation of navigation | Proper buttons and labels (G1–G5) | Page rows are `div role="button"` with no keyboard activation; the name field's pencil is a clickable SVG; layer rows can't be focused | partial | S (pages, pencil) / M (layer tree) | M | L |
| 22 | Accessibility: labels on icon buttons | OBSERVED (G2) | 30 aria-label/title attributes across components; undo/redo labelled | done | — | — | — |
| 23 | Live price | OBSERVED (F1) | None | missing | M | M | Needs **your** price list; I must not invent prices |
| 24 | Add to cart | OBSERVED (F1) | Inert button | missing | L | H | Needs a commerce backend; never theirs |
| 25 | Profile, language and sub-legend sets | INFERRED (A5) | Language and Sub-legend done, built independently from Unicode CLDR keyboard data and published input standards (README, "Languages and sub-legends"). Profile is saved with the design (an undo step) but changes no artwork yet | partial | L for profiles | M | Profiles need new artwork |
| 26 | Performance with large selections and fast typing | UNKNOWN | Per-key memoised components; edits coalesce in 500 ms windows (README rules 3 and 6). Not profiled | partial | S to profile | L | L |
| 27 | Keyboard view controls (fit / centre) | INFERRED (A6) | The canvas scales to fit; no pan or zoom | differs | M | L | L |

## Proposed order

The brief asked to stop here for approval. On 2026-11-15 you replied "complete all the phases", which I take as approval of this order. I picked the first group because it needs no outside data, keeps the architecture rules, and adds the most value.

**Implemented in R5:**

1. **Design file and autosave** (rows 1, 2, 3): one versioned, validated JSON format, used both for download/open and for autosave to this browser with restore on reload. → [impl/design-persistence.md](impl/design-persistence.md)
2. **Keyboard shortcuts** (rows 6, 7, 8): Escape, Ctrl+A, and arrow nudge with Shift for ×10. → [impl/keyboard-shortcuts.md](impl/keyboard-shortcuts.md)
3. **Accessibility quick wins** (row 21, the S part): page switcher and name-field focus as real buttons. → [impl/a11y-quick-wins.md](impl/a11y-quick-wins.md)

**Not started**, waiting for your call or your data:

4. Copy/paste transform values and rotate 45° (rows 12, 13). S; good next candidates.
5. A shareable self-contained link (row 4). Needs a decision on URL length versus a backend.
6. Responsive, collapsible panels (row 20). L.
7. Snapping and guides with canvas dragging (row 14). L.
8. A palette with ΔE matching (row 17). Needs your palette.
9. Pricing from a config file (row 23). Needs your prices.
10. ~~Adding and deleting legend layers (rows 9, 10).~~ Done on 2026-11-15: see [impl/key-layers.md](impl/key-layers.md).
11. Add to cart, profiles and languages (rows 24, 25). Need a backend and new artwork.
