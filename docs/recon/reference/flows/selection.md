# Flow 5: Select one key, multi-select, select a row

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
| Hint text | The layer column says to click keys to edit them | OBSERVED (paraphrased) | E3 |
| Selection model | Selecting keys fills a **legend layer list**; editing needs an element picked in that list | OBSERVED (empty-state text and disabled controls) | E2, E3 |
| Modifier keys | Constants for Shift, Control and Menu exist in a shared chunk | INFERRED, low confidence | E4 inferences 17–19 |
| Global listeners | `body` has capture-phase `click`, `mousedown` and `focus` listeners (typical of a press/focus-management library); `html` has none. Keyboard handlers, if any, are on `document` or `window`, which this tool cannot select | OBSERVED | L1, L2 |
| Marquee or row selection, selection visuals | — | UNKNOWN (the `canvas` may be a marquee layer) | E2 |
