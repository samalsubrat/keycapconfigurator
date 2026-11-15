# Flow 8: Change key colours

**Status: NOT OBSERVED INTERACTIVELY.** This flow needs a visitor to click in the reference page. REA's browser tools are passive, and the plan forbids the tool that drives the browser (`capture_browser_scenario`). You chose to complete all phases without performing the flows, so this record holds only what the passive captures show. Every runtime behaviour is UNKNOWN.

**Evidence available:**

| Ref | Tool | Evidence id |
| --- | --- | --- |
| E2 | `inspect_web_page` | `ev_108cfbef…08ee` |
| E3 | screenshot | `ev_4ff928a0…7d` |
| E4 / E5 | `analyze_web_bundle` | `ev_df9ad578…7c40` / `ev_f33e49ed…90b5` |
| O1 | idle `observe_web_session` (20 s, no navigation) | `ev_fd02f727…3a84` |
| L1 / L2 | `inspect_web_event_listeners` on `body` and on `html` | `ev_5fcf9105…63e1c7` / `ev_b047a9fb…258a` |

Full bundle: `%LOCALAPPDATA%\rea-evidence\r2-passive.json` (13 records, outside the repo).

**Tool limitation found in R2:** `observe_web_session` keeps only navigation metadata (O1 limitations: "headers, bodies, cookies, console values, and payloads are not captured"). Request and response **shapes** need `inspect_web_page` with an `observation_ms` window instead. Any rerun of this flow should use that.

| Item | Finding | Tag | Ref |
| --- | --- | --- | --- |
| Palette | A grid of named swatches, each a toggle button with a code and a hex value; one is pressed | OBSERVED (structure; values deliberately not recorded) | E2, E3 |
| Free colour | Hue (0–360), saturation (0–100) and lightness (0–100) sliders; a format menu; a hex field | OBSERVED | E2 |
| Matching | "Find the nearest swatch to this hex", with a selectable maximum ΔE | OBSERVED (controls) / INFERRED (free colours snap to the palette) | E2 |
| Group colours (accent, modifiers, alphas, navigation) | Not visible at rest; probably under Setup or per selection | UNKNOWN | — |
| Throttling while dragging | — | UNKNOWN | — |
