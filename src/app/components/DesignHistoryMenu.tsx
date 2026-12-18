'use client'

import React, { useEffect, useRef, useState } from 'react'
import { useStore } from 'zustand'
import { ChevronDown, History, RotateCcw, Save } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { savedDesignOf } from '@/lib/persistence/design-file'
import {
  isBlankDesign, loadVersions, MAX_VERSIONS, openVersion, REASON_LABEL, recordVersion, startOver, versionsStore,
} from '@/lib/persistence/versions'
import type { DesignModel } from '@/lib/svg/design-model'
import { editorStore } from '@/store/editor-store'

/**
 * Previous Versions, beside the Select menu: start over (after a confirm, and undoable),
 * open one of the last saved versions, or save this one (versions.ts).
 * `artwork` is the parsed artwork, which versions are checked against.
 */
const DesignHistoryMenu = ({ artwork }: { artwork: DesignModel }) => {
  const [open, setOpen] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const isBlank = useStore(editorStore, isBlankDesign)
  const versions = useStore(versionsStore, s => s.versions)
  const loaded = useStore(versionsStore, s => s.loaded)

  useEffect(() => { if (open && !loaded) void loadVersions() }, [open, loaded])

  useEffect(() => {
    if (!open) return
    const close = () => { setOpen(false); setConfirming(false) }
    const onDown = (e: PointerEvent) => { if (!rootRef.current?.contains(e.target as Node)) close() }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const close = () => { setOpen(false); setConfirming(false) }

  const reset = () => {
    // The design as it is now becomes a version first, so starting over loses nothing.
    void recordVersion(savedDesignOf(editorStore.getState()), 'before-reset')
    startOver(editorStore)
    close()
  }

  const save = () => {
    void recordVersion(savedDesignOf(editorStore.getState()), 'saved')
    editorStore.getState().setNotice({ kind: 'info', text: `Saved this version. The last ${MAX_VERSIONS} are under Previous Versions.` })
    close()
  }

  return (
    <div ref={rootRef} className='relative' data-testid='history-menu'>
      <Button
        variant='outline' size='sm' className='bg-white'
        aria-expanded={open} aria-haspopup='menu'
        title='Start over, or go back to a recent version'
        onClick={() => { setOpen(o => !o); setConfirming(false) }}
      >
        <History /> Previous Versions <ChevronDown className='size-3.5' />
      </Button>
      {open && (
        <div role='menu' aria-label='Previous Versions' className='absolute left-0 top-10 z-30 w-72 rounded-md border border-gray-300 bg-white p-1 text-sm shadow-lg'>
          {confirming && !isBlank ? (
            <div className='space-y-2 p-2' role='alertdialog' aria-label='Start over?'>
              <p className='font-semibold'>Start over?</p>
              <p className='text-xs text-muted-foreground'>
                Every change is cleared: colours, legends, added layers, pictures, Language, profile and the board picture. Undo brings it back, and the design is kept under Recent versions.
              </p>
              <div className='flex justify-end gap-1.5'>
                <Button variant='ghost' size='sm' onClick={() => setConfirming(false)}>Cancel</Button>
                <Button variant='destructive' size='sm' onClick={reset}>Start over</Button>
              </div>
            </div>
          ) : (
            <>
              <button
                type='button' role='menuitem'
                disabled={isBlank}
                className='flex w-full cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-left text-destructive enabled:hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-50'
                onClick={() => setConfirming(true)}
              >
                <RotateCcw className='size-4' /> Start over…
              </button>
              <div role='group' aria-label='Recent versions' className='border-t border-gray-200 pt-1 mt-1'>
                <p className='px-2 pt-1 text-xs font-semibold text-gray-500'>Recent versions</p>
                {versions.length === 0 ? (
                  <p className='px-2 py-1.5 text-xs text-muted-foreground'>
                    None yet. Save file and Save this version keep the last {MAX_VERSIONS} here, and so does starting over.
                  </p>
                ) : versions.map(version => (
                  <button
                    key={version.id}
                    type='button' role='menuitem'
                    data-version={version.id}
                    className='flex w-full cursor-pointer items-start gap-2 rounded-sm px-2 py-1.5 text-left hover:bg-gray-100'
                    onClick={() => { openVersion(editorStore, artwork, version); close() }}
                  >
                    <History className='mt-0.5 size-4 shrink-0 text-gray-500' />
                    <span className='min-w-0'>
                      <span className='block truncate'>{version.name || 'Untitled design'}</span>
                      <span className='block text-xs text-muted-foreground'>
                        {REASON_LABEL[version.reason]} · {new Date(version.savedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
              <div className='border-t border-gray-200 mt-1 pt-1'>
                <button
                  type='button' role='menuitem'
                  className='flex w-full cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-left hover:bg-gray-100'
                  onClick={save}
                >
                  <Save className='size-4' /> Save this version
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}

export default DesignHistoryMenu
