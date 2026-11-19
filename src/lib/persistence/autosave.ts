import type { StoreApi } from 'zustand/vanilla'
import { addSavedFonts } from '@/lib/fonts/font-store'
import type { DesignModel } from '@/lib/svg/design-model'
import type { EditorState } from '@/store/editor-store'
import { parseDesign, savedDesignOf, serializeDesign } from './design-file'

/**
 * Autosave keeps the design in this browser's localStorage and brings it back
 * on the next visit. It stores the same versioned format as a downloaded
 * design file (design-file.ts).
 */

export const AUTOSAVE_KEY = 'keycap-configurator:design'
/** Where an autosave that could not be read is kept, instead of being overwritten. */
export const UNREADABLE_KEY = `${AUTOSAVE_KEY}:unreadable`
export const AUTOSAVE_DELAY_MS = 500

export type DesignStorage = Pick<Storage, 'getItem' | 'setItem'>

/** The browser's localStorage, or null where it is unavailable (private modes, blocked storage). */
export function browserStorage(): DesignStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}

export type RestoreResult =
  | { status: 'none' }
  | { status: 'restored'; droppedIds: string[] }
  | { status: 'failed'; error: string }

/**
 * Load the autosaved design into the store, if there is one. An autosave that
 * cannot be read is copied to UNREADABLE_KEY first, so the next autosave does
 * not destroy it. `base` is the parsed artwork.
 */
export function restoreAutosave(store: StoreApi<EditorState>, storage: DesignStorage, base: DesignModel): RestoreResult {
  let text: string | null
  try {
    text = storage.getItem(AUTOSAVE_KEY)
  } catch {
    return { status: 'failed', error: 'Browser storage is not available, so the design is not saved.' }
  }
  if (text === null) return { status: 'none' }
  const result = parseDesign(text, base)
  if (!result.ok) {
    try { storage.setItem(UNREADABLE_KEY, text) } catch { /* nothing more can be done */ }
    return { status: 'failed', error: `Your last design could not be restored. ${result.error}` }
  }
  // Its uploaded fonts first, so its legends draw in them straight away.
  addSavedFonts(result.design.fonts)
  store.getState().restoreDesign(result.design)
  return { status: 'restored', droppedIds: result.droppedIds }
}

export interface Autosave {
  /** Write any pending change now (for example when the page is being hidden). */
  flush: () => void
  stop: () => void
}

/** Save the document a short while after each change to it. */
export function startAutosave(
  store: StoreApi<EditorState>,
  storage: DesignStorage,
  options: { delayMs?: number; onError?: (message: string) => void } = {},
): Autosave {
  const delayMs = options.delayMs ?? AUTOSAVE_DELAY_MS
  let timer: ReturnType<typeof setTimeout> | null = null
  let failed = false

  const write = () => {
    timer = null
    try {
      storage.setItem(AUTOSAVE_KEY, serializeDesign(savedDesignOf(store.getState())))
      failed = false
    } catch {
      // Report once per run of failures, not on every edit.
      // Pictures are the usual cause: browser storage holds only a few megabytes.
      if (!failed) options.onError?.('The design could not be saved in this browser (storage is full or blocked). Use “Save file” to keep it.')
      failed = true
    }
  }

  const unsubscribe = store.subscribe((state, prev) => {
    if (
      state.theme === prev.theme && state.overrides === prev.overrides
      && state.layers === prev.layers && state.keyboard === prev.keyboard && state.profile === prev.profile
      && state.boardPicture === prev.boardPicture && state.designName === prev.designName
    ) return
    if (timer !== null) clearTimeout(timer)
    timer = setTimeout(write, delayMs)
  })

  return {
    flush: () => {
      if (timer === null) return
      clearTimeout(timer)
      write()
    },
    stop: () => {
      unsubscribe()
      if (timer !== null) clearTimeout(timer)
      timer = null
    },
  }
}
