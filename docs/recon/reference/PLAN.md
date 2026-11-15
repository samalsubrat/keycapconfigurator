# Reference configurator observation plan

This plan covers how we observe the reference configurator with REA and turn what we see into specs for our own app. It follows the brief's hard rules:

- We observe behaviour and the structure of data only.
- Nothing of theirs (code, styles, artwork, fonts, text, catalogue, prices or response values) enters this repository.
- Their name and branding never appear in our UI or code.
- We never call their APIs or load their assets from our app.

## Setup (Phase R0, verified)

| Item | Value | Evidence |
| --- | --- | --- |
| REA | `rea` 6.9.0, stdio MCP server; 160+ tools, of which the `*_web_*` / `*_browser_*` ones are used here | MCP `initialize` + `tools/list` |
| CDP endpoint | `http://127.0.0.1:9222`, Chrome/157.0.8103.78, protocol 1.3 | `list_browser_targets` → `ev_1ce0e9fabd8eababed2aad66b148b5ac9d47d6c1025912d64a1d2360a05d6a8c` |
| Target | page `3D61696B81B5179F00B8F11E0D1A5FA7`, origin `https://thockfactory.com`, path `/us/configurator` | same evidence |
| Other targets | 2 non-page targets (Chrome's own omnibox popups), excluded | same evidence |

Limitation that evidence records: "CDP discovery could not establish debugger attachment state" for the target. This does not block passive inspection.

The target id changes if the tab is closed or reloaded into a new process. Each phase re-runs `list_browser_targets` before it captures anything.

## Tools we use, and tools we do not

| Use | Tool | Why it is allowed |
| --- | --- | --- |
| Yes | `list_browser_targets` | Read-only discovery |
| Yes | `inspect_web_page` | Passive: no script evaluation, navigation, clicks or mutation |
| Yes | `analyze_web_bundle` | Static analysis of scripts the page already loaded |
| Yes | `observe_web_session` | Passive recording while **you** operate the page |
| Yes | `capture_web_screenshot`, `compare_web_screenshots` | Visible viewport only |
| Yes | `compare_web_captures` | Compares our own captures |
| **No** | `capture_browser_scenario` | It drives the browser itself. That goes beyond "observe what a normal visitor sees" and against the passive rule |
| **No** | `observe_web_execution` | It instruments the page (code coverage). That is more than passive observation |
| **No** | `act_on_build_computer`, `start_build_*`, anything that clicks or types | Same reason |

Capture options we keep off or narrow:

- `include_script_sources`: only in R1, for `analyze_web_bundle`. Script bytes stay in REA's evidence outside this repo and are never exported into it.
- `include_storage_fingerprints`: off. Storage *keys* only, so no stored values are captured.
- `include_console_text`: off by default. Console output can carry personal or session data. It is turned on only for a specific question, and nothing that looks like a secret or personal data is written down.
- `include_json_body_shapes`: on. It records paths and types, never values.

Evidence bundles (`export_evidence_bundle`) are written outside the repository (to `%LOCALAPPDATA%\rea-evidence\`, never under `docs/`). The specs cite evidence ids only.

## How a flow capture works

`observe_web_session` records only while its window is open. Network and DOM coverage starts when the window opens. Anything you do before that is not recorded, and the absence of an event never proves it did not happen. So the order is:

1. I post the numbered steps for a flow.
2. You set the page to the flow's **starting state** and reply `ready`.
3. I open an observation window, normally **90 seconds**, and say so in one line before the call.
4. As soon as you see that line, perform the steps at a normal pace, then wait until the window closes. Do not navigate away or reload unless the flow says so.
5. I take a screenshot and an `inspect_web_page` snapshot of the end state. Then I write `docs/recon/reference/flows/<name>.md` with:
   - the trigger
   - UI changes
   - network activity (shapes only)
   - timing
   - edge cases
   - evidence ids
   - UNKNOWNs
6. I stop. You reply `next`, `skip`, or `redo`.

If Claude Code's own tool deadline is shorter than the window, I report it and shorten the window; I do not repeat an uncertain capture. During a window, please do not type anything personal (name, email, address) into the page.

## Flows

Control names below use the brief's terms. The reference's exact labels are confirmed from the R1 accessibility tree, and the steps are reissued with the exact labels before each flow.

### 1. Load and initial state (`load-initial`)
Starting state: any.
1. Within the window, reload the tab once (Ctrl+R).
2. Do nothing else until the page has finished loading and the window closes.

Then I capture a screenshot and a full passive inspection. This flow records the default profile, language and layout, and the load requests (shapes only).

### 2. Change profile (`change-profile`)
Starting state: freshly loaded, nothing changed.
1. Open the profile control.
2. Pick a different profile than the default.
3. Wait about 5 seconds.
4. Pick a third profile, if one exists.
5. Switch back to the default profile.

### 3. Change language and layout (`change-language-layout`)
Starting state: default profile.
1. Open the language control and pick another language.
2. Wait about 5 seconds.
3. Open the layout control, if one exists, and pick another layout.
4. Wait about 5 seconds.
5. Restore both defaults.

### 4. Sub-legend and keycap units (`toggle-options`)
Starting state: defaults.
1. Turn the sub-legend option on.
2. Wait 3 seconds, then turn it off.
3. Turn the keycap units option on.
4. Wait 3 seconds, then turn it off.

### 5. Selection (`selection`)
Starting state: nothing selected.
1. Click one alpha key (for example A).
2. Click a different key.
3. Shift-click a third key. If Shift does nothing, try Ctrl-click and tell me which one worked.
4. Select a whole row, by whatever means the UI offers (a row handle, a layer group or a drag). Tell me which you used.
5. Click empty canvas to deselect.
6. Press Escape once with a key selected, to see whether Escape deselects.

### 6. Edit a legend (`edit-legend`)
Starting state: one alpha key selected.
1. Type a new legend, one character at a time, at normal speed. This shows any debounce.
2. Change the font family.
3. Change the font weight.
4. Change the font size, once by typing and once by an arrow or stepper.
5. Change the alignment.
6. Change the legend colour, once by dragging and once by typing a hex value.

### 7. Add an icon (`add-icon`)
Starting state: one key selected.
1. Open the icon picker.
2. Search for or pick an icon.
3. Switch it between the solid, regular and light variants.
4. Remove the icon, if the UI allows.

### 8. Key colours (`key-colors`)
Starting state: defaults.
1. Change the accent colour.
2. Change the modifiers colour.
3. Change the alphas colour.
4. Change the navigation colour.
5. Drag one colour continuously for about 2 seconds, so we can see whether updates are throttled.

### 9. Move, rotate, align, snap (`transform-legend`)
Starting state: one legend selected.
1. Drag the legend slowly across the key, pausing near the centre and near the edges. This shows any snapping or guides.
2. Use the arrow keys to nudge it, with and without Shift.
3. Rotate it.
4. Use each alignment button once.

### 10. Undo and redo (`undo-redo`)
Starting state: after flow 9, still on the same key.
1. Press Ctrl+Z three times.
2. Press Ctrl+Shift+Z once, then Ctrl+Y once.
3. Use the on-screen undo and redo buttons, if they exist.
4. Make a new edit, then try redo. This shows whether a new edit clears the redo history.

### 11. Responsive (`responsive`)
Starting state: defaults. This flow uses three windows, one per width.
1. Window A: resize the browser to about 1024 px wide.
2. Window B: resize to about 768 px. Open and close any panel toggles that appear.
3. Window C: resize to about 390 px, or use DevTools device mode with a phone preset. Open and close any panel toggles that appear.

I take a screenshot at each width.

### 12. Add to cart (`add-to-cart`)
Starting state: a design with at least one change.
1. Press the add-to-cart button.
2. If a cart drawer or page appears, look at it, then stop.

**Do not** go to checkout. Do not enter an email, address or payment details, and do not complete any purchase. This flow records the shape of what is sent and the UI response only.

## After the flows

- **R3:** `BEHAVIOR_SPEC.md` (each behaviour tagged OBSERVED, INFERRED or UNKNOWN, with evidence ids) and `DATA_MODEL_OBSERVED.md` (structure only, no values).
- **R4:** `GAP_ANALYSIS.md` against this app, plus a proposed implementation order. It waits for your approval.
- **R5+:** approved items only, each with a spec delta in `impl/<item>.md`, tests, and one commit.

## Open points

- **Other origins.** If the page loads assets or APIs from other origins (CDN, fonts, analytics, a commerce backend), I will list them in R1 and ask before adding any to `allowed_origins`. Until then, captures are limited to `https://thockfactory.com`.
- **Phase gates.** The brief asks for `pnpm build` and a commit at every phase gate. Phases that change only docs skip the tests, as the brief allows, but still run lint and build.
