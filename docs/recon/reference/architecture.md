# Reference configurator: static architecture (Phase R1)

**Scope.** This is passive inspection of the configurator page as a visitor sees it, with no interaction. It describes behaviour and structure only. No code, styles, artwork, text, catalogue values or prices are reproduced.

**Tags.** OBSERVED means REA recorded it directly. INFERRED means a conclusion drawn from observed facts, with the reasoning given. UNKNOWN means not established.

## Evidence

| Ref | Tool | Evidence id | What it holds |
| --- | --- | --- | --- |
| E1 | `list_browser_targets` | `ev_1ce0e9fabd8eababed2aad66b148b5ac9d47d6c1025912d64a1d2360a05d6a8c` | Target `3D61696B81B5179F00B8F11E0D1A5FA7`, origin `https://thockfactory.com` |
| E2 | `inspect_web_page` (accessibility text, JSON body shapes, storage keys; no script sources, no console text, no storage fingerprints) | `ev_108cfbef8e7b58e5eca885a58b5440cb30d70f5543a20ad1bda5373b5c4908ee` | DOM (3,686 nodes), accessibility tree (1,402 nodes), 28 scripts, 39 resources, storage inventory |
| E3 | `capture_web_screenshot` | `ev_4ff928a03547ae2eb8d2ab6dfd241a941d1e46e3a521a8f68d5ca3a73b1fe87d` | Viewport 1920×961, PNG sha256 `69f4f4fd…d113c` |
| E4 | `analyze_web_bundle` (no source maps; 1 GiB heap) | `ev_df9ad578faf9186f2dce518e0b2a5917e7158f78b459d92fa9c4768034467c40` | Vendor fingerprints, endpoints, route candidates |
| E5 | `analyze_web_bundle` retry (4 GiB heap) | `ev_f33e49ed8442dedfeda7d3835bd6726a1f2d2d8a154651103fad624b8b5e90b5` | Same findings; the one failed script timed out instead |

The bundle is stored outside the repository, at `%LOCALAPPDATA%\rea-evidence\r1-static.json` (10 records). The screenshot is beside it, at `r1-initial-viewport.png`. Neither is committed: the screenshot shows their artwork and prices.

## Coverage limits

- **Capture window.** E2 observed for 500 ms after attach. Network and console activity from before attach is unavailable (E2 limitation). So E2's empty network list says nothing about what the page loaded.
- **Other origins.** Some content from origins other than the page's own was excluded by the origin policy, and those origins were not identified (E2 `completeness.excluded`):
  - 1 script
  - 1 resource
  - 2 DOM URLs
  - 4 scripts with no attributable origin
- **One script not analysed.** One vendor chunk (173,408 bytes, `scr_0189…`) was never analysed. It exhausted the 1 GiB analyser heap in E4, then hit the 30 s per-script deadline in E5. Its contents are UNKNOWN. I did not retry again.
- **No source maps.** No script declares a source map (E2: 0 of 28). Static analysis worked on minified code only.
- **Static findings.** Bundle findings are static candidates. They do not prove that a request runs (E4 limitations).
- **One state captured.** Only the initial state of the "Design" tab was captured. The "Setup" tab and every interactive state need a click from the user, so they come in Phase R2.

## 1. Rendering approach

| # | Finding | Tag | Evidence |
| --- | --- | --- | --- |
| 1.1 | The keyboard is **HTML, not one SVG and not WebGL**. Each key is a `div` with `data-key-id` (106 of them). | OBSERVED | E2 DOM: `data-key-id` on 106 `DIV` nodes |
| 1.2 | Each key holds a small inline `svg` with `data-keycap-lighting`, plus gradients, masks and filters. This draws the cap's shading. | OBSERVED (element structure) / INFERRED (purpose: name, and 79 `linearGradient`, 17 `mask`, 2 `filter` in the DOM) | E2 DOM |
| 1.3 | Legends are **HTML elements**: a `data-keycap-legends` container per key (106), holding `data-keycap-legend` items (124, so some keys have several legends). They are not SVG `<text>`. | OBSERVED | E2 DOM |
| 1.4 | Icons inside legends are inline `svg` marked `data-…-recolorable` (15 at load), inside a legend item. | OBSERVED | E2 DOM chain `svg < SPAN < DIV[data-keycap-legend]` |
| 1.5 | 105 of the 106 key elements carry a `data-sc` attribute. Its meaning is UNKNOWN; it may be a scan code. | OBSERVED / UNKNOWN meaning | E2 DOM |
| 1.6 | One `canvas` (aria-hidden) sits beside the key layer inside a file-drop zone. Its purpose is UNKNOWN. A selection marquee or an overlay are candidates; R2 may show which. | OBSERVED / UNKNOWN | E2 DOM |
| 1.7 | Legend text uses web fonts served by the site's own route as WOFF2 (3 at load), plus one framework-bundled UI font. | OBSERVED | E2 resources (`Font`, `font/woff2`) |
| 1.8 | Each key appears to be positioned as its own element in a nested `div` stack, not laid out from a single SVG file. | INFERRED (7 levels of plain `DIV` ancestors per key; no per-key transform attributes captured, since styles are not captured) | E2 DOM |

## 2. Libraries (vendor fingerprints and DOM markers)

| Library | Tag | Evidence |
| --- | --- | --- |
| Next.js, App Router | OBSERVED, high confidence | E4 `next-runtime` in 6 scripts. Chunk paths `app/[countryCode]/(configurator)/configurator/page-…` (E2 scripts) and route `/:countryCode/configurator` (E4 routes, `next-app-page`) |
| React | OBSERVED, medium confidence | E4 `react-runtime` |
| React Aria Components (or a library built on it) | INFERRED | `data-rac` (9 nodes), `data-file-drop-zone` / `data-file-drop-active`, and `html[data-input-modality]` are its markers (E2 DOM attributes) |
| A Radix-style headless library | INFERRED, weak | `data-state` (11) and `data-orientation` (6), with `aria-haspopup`/`aria-controls` on a menu button (E2) |
| Emotion CSS-in-JS | INFERRED | `data-emotion` on a style element (E2) |
| `next/image` | INFERRED | `data-nimg` (E2) |
| Sentry (error and performance monitoring) | INFERRED | E4 candidates `sentry-trace`, `baggage`, `sentry.sample_rate`, `sentry.dsc` |
| A script-tag analytics provider | INFERRED | A `script` with `data-domain`, loaded through `next/script` (`data-nscript`) (E2). Its origin was excluded, so it is unidentified |

## 3. State management and editor architecture

| # | Finding | Tag | Evidence |
| --- | --- | --- | --- |
| 3.1 | No state library was fingerprinted. The store design (Redux, Zustand, context, …) is UNKNOWN from static analysis. | UNKNOWN | E4 has only React and Next fingerprints; one large vendor chunk was not analysed |
| 3.2 | The configuration can be seeded from URL query parameters named `share`, `preset`, `profile`, `language`, `customLayout` (and possibly `standard`). | INFERRED, low confidence (bare string arguments to a `.get` call, consistent with `URLSearchParams.get`; E4 says such candidates may be other APIs) | E4 inferences 22–27 |
| 3.3 | Shared designs exist server-side and are fetched from `/api/keycaps/shared-designs`. | OBSERVED (static `fetch` call site) / runtime use UNKNOWN | E4 endpoints |
| 3.4 | Generic `GET` and `POST` request helpers exist in the configurator page chunk. | OBSERVED (static), targets UNKNOWN | E4 inferences 13–14 |
| 3.5 | Local persistence uses **IndexedDB** (one database named after the site) and one `localStorage` key for cookie preferences. No session storage or Cache Storage. | OBSERVED (names only; values redacted) | E2 storage |
| 3.6 | Designs are probably saved locally in IndexedDB as well as through "Save". | INFERRED (IndexedDB exists and there is a Save button), UNKNOWN until flow 1 or 10 | E2 |
| 3.7 | There is an undo/redo history: Undo was enabled and Redo disabled at capture time. The tab had been used before attach, so history existed. | OBSERVED (button states) | E2 accessibility: `Undo` focusable, `Redo` disabled |
| 3.8 | Editing works on a **list of legend layers per selection**: move layer up/down, copy/paste legends, delete selected legends, add text, add icon. Each legend has its own transform: X, Y, size, rotation, flips, align. | OBSERVED (control names; all disabled with nothing selected) | E2 accessibility |
| 3.9 | Designs can be imported from a dropped file, since the keyboard area is a file drop zone, and with an **Import** button. | OBSERVED (markers and button) / format UNKNOWN | E2 |
| 3.10 | Keyboard modifiers matter to the editor. Constants named for Shift, Control and Menu (Alt) appear in a shared chunk. | INFERRED, low confidence | E4 inferences 17–19 |

## 4. Routes and endpoint candidates

Request and response **shapes**: none were captured in R1, because the 500 ms window saw no requests (E2 `network.requests` is empty). Shapes come in R2 through `observe_web_session`.

| Candidate | Kind | Tag | Evidence |
| --- | --- | --- | --- |
| `/:countryCode/configurator` | Page route (Next app) | OBSERVED | E4 routes |
| `/`, `/account`, `/contact`, `/legal-notice`, `/privacy-policy`, `/terms-and-conditions` | Navigation targets elsewhere on the storefront | OBSERVED (static strings) | E4 routes |
| `/api/keycaps/shared-designs` | `fetch` call site | OBSERVED (static) | E4 endpoints |
| `/api/configurator/font-object/<content-hash>.woff2` | Font files, content-addressed | OBSERVED (loaded resources) | E2 resources |

## 5. Layout of the UI panels

This comes from E2 (DOM and accessibility tree) and E3 (screenshot). Control names are paraphrased by function; they are not their copy.

```
┌ top bar ──────────────────────────────────────────────────────────────────────┐
│ back link · menu (popup) · editable design name · Save · Import · Share ·     │
│ "center layout" · Undo · Redo ·······························  price · Add to cart │
├ canvas (file-drop zone) ──────────────────────────────────────────────────────┤
│ full-width keyboard: one HTML element per key, legends as HTML, shading SVG   │
├ bottom dock: tabs [Setup | Design] ································ hide-dock toggle ┤
│ Layers column        │ Editor column          │ Transform column │ Colour column  │
│ up/down, copy,       │ empty state until an   │ 6 align buttons, │ swatch grid of │
│ paste, delete;       │ element is picked in   │ X, Y, size,      │ named colours; │
│ empty-state hint;    │ the layer list         │ rotation, rotate │ H/S/L sliders; │
│ Add Text, Add Icon   │                        │ 45°, flips;      │ format menu,   │
│                      │                        │ copy/paste values│ hex field, max │
│                      │                        │                  │ colour-diff menu│
└──────────────────────┴────────────────────────┴──────────────────┴────────────────┘
```

| # | Finding | Tag | Evidence |
| --- | --- | --- | --- |
| 5.1 | **A three-band layout**: top bar, canvas, then a bottom dock that can be collapsed. Unlike our app, there are no left or right side panels. | OBSERVED | E3; E2 accessibility `Hide toolbar` |
| 5.2 | The dock has **two tabs**, "Setup" and "Design". The profile, language and layout options are probably under Setup. | OBSERVED (tabs) / INFERRED (contents) | E2 buttons `Setup`, `Design` (Design focused) |
| 5.3 | The Design tab has four columns: a legend layer list, a text/icon editor, Transform, and Colour (headings level 3 "Editor", "Transform", "Color"). | OBSERVED | E2 headings; E3 |
| 5.4 | With nothing selected, every editing control is **disabled** and empty states explain what to do: pick keys, then pick an element in the list. | OBSERVED | E2 `disabled=true` states; E3 |
| 5.5 | Transform takes **numeric fields** for horizontal and vertical position, size and rotation, plus one-step "rotate 45°" and horizontal and vertical flips. Values can be copied and pasted between legends. | OBSERVED | E2 textboxes and buttons |
| 5.6 | Colour offers a **named swatch palette**: each swatch is a pressed/unpressed toggle button named with a code and a hex value, and exactly one was pressed. There are also HSL sliders (hue 0–360, saturation and lightness 0–100) and **nearest-palette matching** for a typed hex value, with a selectable maximum colour difference shown as ΔE. So free colours appear to snap to the palette. | OBSERVED (controls) / INFERRED (snapping) | E2 buttons with `pressed`, sliders with ranges, combobox "Maximum color difference", textbox "Hex color to match"; E3 |
| 5.7 | The price is shown in the top bar and updates live. | OBSERVED (shown) / live updating UNKNOWN until R2 | E3 |
| 5.8 | Accessibility shows a "skip to content" link, an assertive live alert region, two polite live log regions, a route announcer, and aria labels on icon buttons. | OBSERVED | E2 accessibility |
| 5.9 | Mobile and tablet layouts are UNKNOWN. Only a 1920×961 viewport was captured. | UNKNOWN | E3 |

## 6. Comparison points for later phases

These are noted now and analysed properly in R4.

- **Granularity.** The reference edits per *legend layer*, with a list of legends per key and add, reorder and delete. Our app edits per key or legend, from a fixed set of legends.
- **Colour model.** The reference matches colours to a named palette with ΔE. Our app takes any colour.
- **Persistence and sharing.** The reference has Save, Import, Share, a shared-designs API, IndexedDB and URL seeding. Ours has none (README, "Not implemented yet").
- **Layout.** The reference puts its editing controls in a bottom dock. Ours uses left and right side panels. This does not imply a gap; it is noted only for the responsive review in flow 11.

## 7. UNKNOWNs carried to R2

1. Contents of the Setup tab: profile, language and layout controls, and their names. → flows 2–4
2. What the `canvas` is for. → flows 5 and 9
3. Request and response shapes of Save, Share, Import and add-to-cart. → flows 1, 10 and 12
4. Whether edits persist across a reload, and where they are stored. → flow 1
5. The excluded other origins: 1 script, 1 resource, 2 DOM URLs. → needs your decision (see the report)
6. What the unanalysed vendor chunk `scr_0189…` contains.
