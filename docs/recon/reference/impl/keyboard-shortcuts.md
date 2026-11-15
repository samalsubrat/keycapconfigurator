# Keyboard shortcuts

These cover gap rows 6, 7 and 8. The reference's shortcuts are UNKNOWN (BEHAVIOR_SPEC E2), so this set is our own, following common editor conventions.

| Keys | Action | Where |
| --- | --- | --- |
| Ctrl/Cmd+Z | Undo | Everywhere |
| Ctrl/Cmd+Shift+Z, Ctrl/Cmd+Y | Redo | Everywhere |
| Escape | Deselect | Everywhere |
| Ctrl/Cmd+A | Select every key | Design page |
| Arrow keys | Move the selected legends and icons 1 unit | Design page |
| Shift+arrow keys | Move them 10 units | Design page |

- **Moving.** The arrow keys move the same artwork as Position (every legend and icon of a selected key, or just a selected legend). Holding an arrow key coalesces into **one undo step**, through the store's existing 500 ms coalescing.
- **When shortcuts are ignored.** Keys go to the focused control first. Shortcuts do nothing in text fields and in widgets that use arrow keys themselves: sliders, list boxes, menus, comboboxes, trees and dialogs. They also do nothing when another handler has already called `preventDefault`.
- **Code.** The logic is in `src/lib/keyboard-shortcuts.ts`: `commandOf` maps a key press to a command, and `runCommand` applies it. `page.tsx` only wires the listener. The old undo-only handler is replaced.

## Tests

- `src/lib/keyboard-shortcuts.test.ts` covers mapping, ownership by controls, nudging across legends and icons as one undo step, and no-ops.
- `src/app/page.test.tsx` covers arrows on the canvas, Shift for ten units, keys in a field, Ctrl+A and Escape.

## Checking it by hand

1. Click the A key and press → three times, then Shift+↓. The legend moves 3 units right and 10 down.
2. Press Ctrl+Z once. The whole move is undone.
3. Press Ctrl+A. Every key is outlined. Press Escape. Nothing is selected.
4. Click in the design name field and press ←. Only the caret moves.
