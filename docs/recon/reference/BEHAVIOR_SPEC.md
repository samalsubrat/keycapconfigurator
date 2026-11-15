# Reference configurator: behaviour spec (Phase R3)

This merges [architecture.md](architecture.md) and the twelve [flow records](flows/).

**Tags.** OBSERVED means REA recorded it directly. INFERRED means a conclusion with its basis given. UNKNOWN means not established.

The evidence refs (E2–E5, O1, L1, L2) are defined in the architecture doc and in each flow file.

**Coverage warning.** Every flow was recorded passively, with the page at rest; no visitor interaction was observed (see each flow's status line). So this spec describes **what the UI offers**, not **how it responds**. Every behaviour that depends on an interaction is UNKNOWN.

## A. Page and layout

| # | Behaviour | Tag | Evidence |
| --- | --- | --- | --- |
| A1 | The configurator is one page under a country-prefixed route | OBSERVED | E4 routes |
| A2 | Three bands: a top bar, the keyboard canvas, and a bottom dock | OBSERVED | E2, E3 |
| A3 | The bottom dock can be hidden with a toggle | OBSERVED (control) | E2 |
| A4 | The dock has two tabs, Setup and Design; Design was active | OBSERVED | E2 |
| A5 | Setup holds profile, language and layout options | INFERRED | E2 (no such controls in Design), E4 (query parameter names) |
| A6 | A control re-centres or re-fits the keyboard view | INFERRED from its name | E2 |
| A7 | Layout on tablets and phones | UNKNOWN | — |

## B. Rendering

| # | Behaviour | Tag | Evidence |
| --- | --- | --- | --- |
| B1 | Each key is its own element with an id attribute, drawn with a per-key shading SVG | OBSERVED | E2 |
| B2 | Legends are text elements per key; a key can have several | OBSERVED | E2 |
| B3 | Icons are inline vector graphics inside legends and can be recoloured | OBSERVED | E2 |
| B4 | Legend fonts are WOFF2 files fetched from the site's own route, cached by content hash | OBSERVED | E2 |
| B5 | What the overlay canvas does | UNKNOWN | E2 |

## C. Selection and editing

| # | Behaviour | Tag | Evidence |
| --- | --- | --- | --- |
| C1 | With nothing selected, every editing control is disabled and empty states explain the next step | OBSERVED | E2, E3 |
| C2 | Clicking keys fills a per-selection **list of legend layers** | OBSERVED (empty-state text) / INFERRED (mechanics) | E3 |
| C3 | Legend layers can be added (text or icon), reordered, copied, pasted and deleted | OBSERVED (controls) | E2 |
| C4 | Transform: typed X, Y, size and rotation; rotate 45°; flip horizontally and vertically; six align buttons | OBSERVED (controls) | E2 |
| C5 | Transform values can be copied from one legend and pasted onto another | OBSERVED (controls) | E2 |
| C6 | Multi-select with modifier keys | INFERRED, low confidence | E4 |
| C7 | Dragging, snapping, guides, nudging | UNKNOWN | — |
| C8 | Font family, weight, size and alignment controls | UNKNOWN (not shown at rest) | — |

## D. Colour

| # | Behaviour | Tag | Evidence |
| --- | --- | --- | --- |
| D1 | Colours are chosen from a named swatch palette; the current one shows as pressed | OBSERVED | E2 |
| D2 | Free colour is entered with HSL sliders or as hex in a selectable format | OBSERVED | E2 |
| D3 | A typed hex value is matched to the nearest swatch within a selectable maximum ΔE | OBSERVED (controls) / INFERRED (matching) | E2 |
| D4 | How key-group colours (accent, alphas and so on) are set | UNKNOWN | — |

## E. History, persistence and sharing

| # | Behaviour | Tag | Evidence |
| --- | --- | --- | --- |
| E1 | Undo and Redo buttons, enabled to match the history | OBSERVED | E2 |
| E2 | Undo/redo keyboard shortcuts | UNKNOWN | L1, L2 |
| E3 | The design has a name, editable in the top bar | OBSERVED | E2 |
| E4 | Save, Import and Share actions | OBSERVED (controls) | E2 |
| E5 | A design file can be dropped onto the canvas to import it | OBSERVED (drop-zone markers) / format UNKNOWN | E2 |
| E6 | Shared designs live on the server and are fetched by id | OBSERVED (static call site) / INFERRED (by id) | E4 |
| E7 | The URL can seed `share`, `preset`, `profile`, `language` and `customLayout` | INFERRED, low confidence | E4 |
| E8 | Local storage of the design (IndexedDB) | OBSERVED (database exists) / INFERRED (purpose) | E2 |

## F. Commerce

| # | Behaviour | Tag | Evidence |
| --- | --- | --- | --- |
| F1 | A price next to Add to cart | OBSERVED | E3 |
| F2 | The price updates live with the configuration | UNKNOWN | — |
| F3 | The add-to-cart payload | UNKNOWN | — |

## G. Accessibility

| # | Behaviour | Tag | Evidence |
| --- | --- | --- | --- |
| G1 | A skip-to-content link | OBSERVED | E2 |
| G2 | Icon-only buttons have accessible names | OBSERVED | E2 |
| G3 | Live regions: one assertive alert, two polite logs, and a route announcer | OBSERVED | E2 |
| G4 | Sliders expose their ranges and value text | OBSERVED | E2 |
| G5 | The canvas and the decorative SVGs are hidden from assistive technology | OBSERVED | E2 |
