'use client'

import { useEffect, useRef } from 'react'
import type { StoreApi } from 'zustand/vanilla'
import { addSavedFonts } from '@/lib/fonts/font-store'
import type { DesignModel } from '@/lib/svg/design-model'
import { editorStore, type EditorState } from '@/store/editor-store'
import { parseDesign, savedDesignOf } from './design-file'
import { readShareFragment } from './share-link'
import { recordVersion } from './versions'

/**
 * Open the design a shared link holds (`hash`, see share-link.ts) as one undo
 * step, so undo returns to the design that was open before. `artwork` is the
 * parsed artwork. Returns whether a design was opened; a link that cannot be
 * read is reported as a notice.
 */
export async function openSharedDesign(hash: string, store: StoreApi<EditorState>, artwork: DesignModel): Promise<boolean> {
  const shared = await readShareFragment(hash)
  if (shared.status === 'none') return false
  const { importDesign, setNotice } = store.getState()
  if (shared.status === 'invalid') {
    setNotice({ kind: 'error', text: 'This link holds a design that could not be read. It may have been cut short when it was copied.' })
    return false
  }
  const result = parseDesign(shared.text, artwork)
  if (!result.ok) {
    setNotice({ kind: 'error', text: `Could not open the shared design. ${result.error}` })
    return false
  }
  // The design being replaced is kept under Reset → Recent versions.
  void recordVersion(savedDesignOf(store.getState()), 'before-open')
  addSavedFonts(result.design.fonts)
  importDesign(result.design)
  const dropped = result.droppedIds.length
  setNotice({
    kind: 'info',
    text: `Opened the shared design “${result.design.name}”.${dropped > 0 ? ` ${dropped} edit(s) for elements that are not in this artwork were left out.` : ''} Undo returns to your own design.`,
  })
  return true
}

/**
 * Once the artwork is parsed, open the design in the page's link, if it has
 * one, then take it out of the address bar (so a reload does not open it
 * again over later edits). Runs after the autosave is restored.
 */
export function useSharedDesign(artwork: DesignModel | null): void {
  const done = useRef(false)
  useEffect(() => {
    if (!artwork || done.current || typeof window === 'undefined') return
    done.current = true
    const { hash } = window.location
    if (!hash) return
    void openSharedDesign(hash, editorStore, artwork).then(opened => {
      if (opened || window.location.hash === hash) {
        window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
      }
    })
  }, [artwork])
}
