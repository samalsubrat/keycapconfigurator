# Design persistence: autosave, design files and versioning

These cover gap rows 1, 2 and 3. Design and naming are our own. The reference only shows that its configurator has *some* save, import and share features (BEHAVIOR_SPEC E4–E8); none of its formats were observed or used.

## What we built

- **One saved format** (`src/lib/persistence/design-file.ts`). It is JSON with these fields:
  - `format: "keycap-configurator.design"` and `version: 1`
  - `name`
  - `theme`: every `SVGTheme` field
  - `overrides`: keyed by derived element id

  Only the document is saved. Selection, hidden layers, the active page and history are view state and stay out.
- **Strict reading.** Every field is type-checked, and a field must apply to its element:
  - keys take `fill` only
  - icons take position, size, rotation, flip, fill and opacity
  - legends take every field

  A non-design file, a newer version, an unknown field or a bad value refuses **the whole file**; nothing is half-applied. Overrides for ids the artwork no longer has are left out and counted, so a design survives artwork changes.
- **Versioning.** `version` is checked. Newer files are refused with a clear message. `migrate()` is the single place to upgrade older versions once version 2 exists.
- **Autosave** (`autosave.ts`, `use-design-autosave.ts`):
  - It writes to `localStorage` 500 ms after the last document change.
  - It also writes on `pagehide` and when the tab is hidden, so the last edit is kept.
  - Storage failures, such as a full quota or blocked storage, are reported once.
- **Restore.** Once the artwork is parsed, the autosave is loaded without an undo step. It is skipped if the user has already edited. An autosave that cannot be read is copied to `keycap-configurator:design:unreadable` before anything overwrites it, and the user is told.
- **Save file / Open file** buttons sit under the design name in the left panel:
  - Opening a file is **one undo step**.
  - Files over 1 MB are refused unread.
  - The downloaded file is named after the design.
- **The design name** moved from `LeftBar` local state into the store (`designName`), so it is saved. Renaming is not an undo step, to match selection and view state.
- **Messages.** Success and error notices live in the store as `notice` and show under the buttons: errors with `role="alert"`, others with `role="status"`.

## Decisions

- **`localStorage` rather than IndexedDB.** A design is a few kB, and the synchronous API keeps restore simple.
- **One autosave slot**, with no history of versions. Snapshots would need a UI to pick one; download a file to keep a version.
- **No shareable link.** It is out of scope: it needs either a backend or very long URLs (gap row 4).

## Tests

| File | What it covers |
| --- | --- |
| `src/lib/persistence/design-file.test.ts` | Round-trip, 13 refusal cases, dropped ids, file names |
| `src/lib/persistence/autosave.test.ts` | Debounce, view state ignored, flush, stop, a single error report, restore, the unreadable backup |
| `src/store/editor-store.test.ts` | Open is one undo step; restore clears history |
| `src/app/page.test.tsx` | Restore on load; autosave of edits; unreadable autosave message; opening a file and undoing it; refusing a non-design; download name and content |

## Checking it by hand

1. `pnpm dev`, then change a key colour and a legend.
2. Reload. The edits are still there, and Undo is disabled.
3. Rename the design, then click **Save file**. A file like `my-design.json` downloads.
4. Change something, then click **Open file** and pick that JSON. The design returns, and Undo goes back to the change.
5. Open any other JSON file. A red message explains the refusal, and nothing changes.
