'use client'

import { useEffect, useRef } from 'react'
import type { DesignModel } from '@/lib/svg/design-model'
import { editorStore } from '@/store/editor-store'
import { browserStorage, restoreAutosave, startAutosave } from './autosave'

/**
 * Once the artwork is parsed (`design` is the artwork itself, without the
 * document's layer changes): restore the autosaved design (once), then keep
 * saving the document after every change. Pending changes are written when
 * the page is hidden or closed, so the last edit is not lost.
 */
export function useDesignAutosave(design: DesignModel | null): void {
  const restored = useRef(false)

  useEffect(() => {
    if (!design) return
    const storage = browserStorage()
    if (!storage) return
    const { setNotice } = editorStore.getState()

    if (!restored.current) {
      restored.current = true
      // Never replace edits made before the artwork finished loading.
      if (editorStore.getState().history.past.length === 0) {
        const result = restoreAutosave(editorStore, storage, design)
        if (result.status === 'failed') setNotice({ kind: 'error', text: result.error })
        else if (result.status === 'restored' && result.droppedIds.length > 0) {
          setNotice({ kind: 'info', text: `Restored your last design. ${result.droppedIds.length} edit(s) for elements that are no longer in the artwork were left out.` })
        }
      }
    }

    const autosave = startAutosave(editorStore, storage, { onError: text => setNotice({ kind: 'error', text }) })
    const onHide = () => autosave.flush()
    const onVisibility = () => { if (document.visibilityState === 'hidden') autosave.flush() }
    window.addEventListener('pagehide', onHide)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('pagehide', onHide)
      document.removeEventListener('visibilitychange', onVisibility)
      autosave.flush()
      autosave.stop()
    }
  }, [design])
}
