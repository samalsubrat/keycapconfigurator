# Accessibility quick wins

This covers the small part of gap row 21.

- **Page switcher.** "Design", "R1-R2 Template" and "R3-R4 Template" were `div role="button"` elements that could not be focused or activated from the keyboard. They are now real `<button>`s, keeping `aria-current="page"`.
- **Rename control.** The pencil next to the design name was a clickable SVG. It is now a labelled button ("Rename design"), and the name field has an accessible name ("Design name").
- **New controls.** The new file buttons have titles and visible labels. The file input is labelled. Notices use `role="alert"` or `role="status"` and have a labelled dismiss button.

**Not done (row 21, M):** making the Layers tree keyboard-operable with roving focus and arrow keys. It needs a tree-widget pattern and its own tests.

## Checking it by hand

1. Press Tab from the name field. Focus reaches Rename, Save file and Open file, then later each page button.
2. Press Enter on "R1-R2 Template". The page switches.
