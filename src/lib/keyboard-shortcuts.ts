import type { StoreApi } from 'zustand/vanilla'
import { isBoardPictureSelected, removeBoardPicture, setBoardPictureBox, BOARD_PICTURE_LAYER_ID } from '@/lib/board-picture'
import { removeLayers } from '@/lib/layers'
import { resolveSelection } from '@/lib/selection'
import type { DesignModel } from '@/lib/svg/design-model'
import type { EditorState } from '@/store/editor-store'

/**
 * Editor keyboard shortcuts. `commandOf` maps a key press to a command and
 * `runCommand` applies it, so both can be tested without a DOM.
 *
 * | Keys                           | Command                                       |
 * | ------------------------------ | --------------------------------------------- |
 * | Ctrl+Z                         | Undo                                          |
 * | Ctrl+Shift+Z, Ctrl+Y           | Redo                                          |
 * | Escape                         | Deselect                                      |
 * | Ctrl+A                         | Select every key (design page)                |
 * | Arrow keys (Shift: ×10)        | Move the selected legends, icons and pictures, or the selected board picture (design page) |
 * | Delete, Backspace              | Delete the selected layers, or the selected board picture (design page) |
 *
 * Ctrl also means Cmd on macOS. `design` is the design as edited (the
 * artwork with the document's layer changes).
 */

/** Arrow-key nudge in SVG units, and with Shift. */
export const NUDGE_STEP = 1
export const NUDGE_STEP_LARGE = 10

export type ShortcutCommand =
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'deselect' }
  | { type: 'select-all' }
  | { type: 'nudge'; dx: number; dy: number }
  | { type: 'delete-layers' }

type KeyPress = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}

export function commandOf(e: KeyPress): ShortcutCommand | null {
  if (e.altKey) return null
  const mod = e.ctrlKey || e.metaKey
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key
  if (mod) {
    if (key === 'z') return e.shiftKey ? { type: 'redo' } : { type: 'undo' }
    if (key === 'y' && !e.shiftKey) return { type: 'redo' }
    if (key === 'a' && !e.shiftKey) return { type: 'select-all' }
    return null
  }
  if (key === 'Escape') return { type: 'deselect' }
  if ((key === 'Delete' || key === 'Backspace') && !e.shiftKey) return { type: 'delete-layers' }
  const arrow = ARROWS[key]
  if (arrow) {
    const step = e.shiftKey ? NUDGE_STEP_LARGE : NUDGE_STEP
    return { type: 'nudge', dx: arrow[0] * step, dy: arrow[1] * step }
  }
  return null
}

/**
 * Whether a key press belongs to the focused control rather than the editor:
 * text entry, and widgets that use arrow keys themselves.
 */
export function isOwnedByControl(target: EventTarget | null): boolean {
  if (!(typeof HTMLElement !== 'undefined' && target instanceof HTMLElement)) return false
  if (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return true
  return target.closest('[role="slider"],[role="listbox"],[role="menu"],[role="menuitem"],[role="option"],[role="combobox"],[role="tree"],[role="dialog"]') !== null
}

const round3 = (n: number): number => Math.round(n * 1000) / 1000

/**
 * Apply a command. Returns true when it did something, so the caller can
 * prevent the browser's default (selecting the page text, scrolling).
 */
export function runCommand(command: ShortcutCommand, store: StoreApi<EditorState>, design: DesignModel | null): boolean {
  const state = store.getState()
  const onDesignPage = state.activePage === 'design'
  switch (command.type) {
    case 'undo':
      state.undo()
      return true
    case 'redo':
      state.redo()
      return true
    case 'deselect':
      if (state.selection.length === 0) return false
      state.clearSelection()
      return true
    case 'select-all':
      if (!design || !onDesignPage) return false
      state.select(design.keys.map(key => key.id))
      return true
    case 'nudge': {
      if (!design || !onDesignPage || state.selection.length === 0) return false
      if (isBoardPictureSelected(state.selection)) {
        const box = state.boardPicture?.box
        if (!box) return false
        setBoardPictureBox(store, { ...box, x: box.x + command.dx, y: box.y + command.dy })
        return true
      }
      const { legends, icons, images } = resolveSelection(design, state.selection)
      const ids = [...legends.map(l => l.id), ...icons.map(i => i.id), ...images.map(i => i.id)]
      if (ids.length === 0) return false
      // Same ids → same coalesce key, so holding an arrow key is one undo step.
      state.updateOverrides(ids, current => ({
        ...(command.dx !== 0 ? { dx: round3((current.dx ?? 0) + command.dx) } : {}),
        ...(command.dy !== 0 ? { dy: round3((current.dy ?? 0) + command.dy) } : {}),
      }))
      return true
    }
    case 'delete-layers':
      // Only layers picked themselves: a selected key keeps its content.
      if (!design || !onDesignPage) return false
      if (state.selection.includes(BOARD_PICTURE_LAYER_ID)) {
        const others = state.selection.filter(id => id !== BOARD_PICTURE_LAYER_ID)
        const removed = removeBoardPicture(store)
        return removeLayers(store, design, others) || removed
      }
      return removeLayers(store, design, state.selection)
  }
}
