# Flow 1: Load and initial state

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
| Trigger | Opening `/<country>/configurator` | OBSERVED (route) | E4 routes |
| UI at rest | Top bar, a full-size keyboard, and a bottom dock on its **Design** tab; every editing control disabled; empty-state hints | OBSERVED | E2, E3 |
| Default layout | A full-size layout with a numpad: 106 key elements | OBSERVED (count) | E2 `data-key-id` ×106 |
| Default profile and language | Shown under **Setup**, which was not opened | UNKNOWN | — |
| Fonts | 3 content-addressed WOFF2 legend fonts from the site's own font route | OBSERVED | E2 resources |
| Load network shapes | Not captured; the page loaded before attach | UNKNOWN | E2 `prior_activity_available: false` |
| Restore after reload | An IndexedDB database exists; whether it restores the design is unknown | OBSERVED (database) / UNKNOWN (behaviour) | E2 storage |
| Background activity | No navigations in a 20 s idle window | OBSERVED | O1 |

**UNKNOWNs:** load order, loading skeleton or spinner, error state, and the persistence round-trip.

**Rerun steps:** reload inside a 30 s `inspect_web_page` window with `include_json_body_shapes`.
