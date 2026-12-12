'use client'

import React, { useRef } from 'react'
import { FileDown, FolderOpen, Link2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { addSavedFonts } from '@/lib/fonts/font-store'
import { designFileName, parseDesign, savedDesignOf, serializeDesign } from '@/lib/persistence/design-file'
import { shareLink } from '@/lib/persistence/share-link'
import { recordVersion } from '@/lib/persistence/versions'
import type { DesignModel } from '@/lib/svg/design-model'
import { editorStore, useEditorStore } from '@/store/editor-store'

/**
 * Design files bigger than this are refused unread. A design without pictures
 * is a few tens of kB; its pictures (MAX_DESIGN_PICTURE_BYTES on keys and
 * BOARD_PICTURE_LIMITS.bytes for the board picture, each a third larger as
 * base64) are the rest.
 */
export const MAX_DESIGN_FILE_BYTES = 64 * 1024 * 1024

function download(text: string, filename: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

/** Read and apply a design file. `design` is the parsed artwork. Exported for tests. */
export async function openDesignFile(file: File, design: DesignModel): Promise<void> {
  const { importDesign, setNotice } = editorStore.getState()
  if (file.size > MAX_DESIGN_FILE_BYTES) {
    setNotice({ kind: 'error', text: `“${file.name}” is too large to be a design file.` })
    return
  }
  const result = parseDesign(await file.text(), design)
  if (!result.ok) {
    setNotice({ kind: 'error', text: `Could not open “${file.name}”. ${result.error}` })
    return
  }
  // The design being replaced is kept under Reset → Recent versions.
  void recordVersion(savedDesignOf(editorStore.getState()), 'before-open')
  addSavedFonts(result.design.fonts)
  importDesign(result.design)
  const dropped = result.droppedIds.length
  setNotice({
    kind: 'info',
    text: `Opened “${result.design.name || file.name}”.${dropped > 0 ? ` ${dropped} edit(s) for elements that are not in this artwork were left out.` : ''} Undo returns to the previous design.`,
  })
}

/**
 * Copy a link that holds the whole design (without its pictures; see
 * share-link.ts). Where the browser does not allow copying, the link is put
 * in the address bar instead. Exported for tests.
 */
export async function copyShareLink(): Promise<void> {
  const { setNotice } = editorStore.getState()
  const { url, pictures, fonts } = await shareLink(savedDesignOf(editorStore.getState()), window.location.href)
  const missing = [pictures > 0 ? `${pictures} picture${pictures === 1 ? '' : 's'}` : '', fonts > 0 ? `${fonts} uploaded font file${fonts === 1 ? '' : 's'}` : ''].filter(Boolean)
  const left = missing.length > 0 ? ` Links leave out pictures and uploaded fonts (${missing.join(' and ')} here); use “Save file” to share them.` : ''
  try {
    await navigator.clipboard.writeText(url)
    setNotice({ kind: 'info', text: `Link copied: anyone who opens it gets this design.${left}` })
  } catch {
    window.history.replaceState(window.history.state, '', url)
    setNotice({ kind: 'info', text: `This browser did not allow copying, so the link is in the address bar: copy it from there.${left}` })
  }
}

/**
 * Download the design as a JSON file, open one, or copy a link to it. The
 * same format is used for autosave, so a downloaded file always opens again.
 */
const DesignFileControls = ({ design }: { design: DesignModel | null }) => {
  const inputRef = useRef<HTMLInputElement>(null)
  const notice = useEditorStore(s => s.notice)
  const setNotice = useEditorStore(s => s.setNotice)

  const save = () => {
    const state = editorStore.getState()
    const saved = savedDesignOf(state)
    download(serializeDesign(saved), designFileName(state.designName))
    // A saved file is also one of the recent versions (Reset menu).
    void recordVersion(saved, 'saved')
  }

  const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.currentTarget.files?.[0]
    // Clear the input so choosing the same file again still fires a change.
    e.currentTarget.value = ''
    if (file && design) void openDesignFile(file, design)
  }

  return (
    <div className='space-y-2'>
      <div className='grid grid-cols-2 gap-1'>
        <Button type='button' variant='outline' size='sm' onClick={save} title='Download this design as a JSON file'>
          <FileDown /> Save file
        </Button>
        <Button type='button' variant='outline' size='sm' disabled={!design} onClick={() => inputRef.current?.click()} title='Open a design JSON file'>
          <FolderOpen /> Open file
        </Button>
        <input
          ref={inputRef}
          type='file'
          accept='.json,application/json'
          className='hidden'
          aria-label='Design file to open'
          onChange={onFile}
          data-testid='design-file-input'
        />
        <Button
          type='button' variant='outline' size='sm' className='col-span-2'
          title='Copy a link that opens this design (pictures are left out)'
          onClick={() => { void copyShareLink() }}
        >
          <Link2 /> Copy share link
        </Button>
      </div>
      {notice && (
        <div
          role={notice.kind === 'error' ? 'alert' : 'status'}
          className={`flex items-start gap-1 rounded-md border px-2 py-1 text-xs ${notice.kind === 'error' ? 'border-destructive/40 text-destructive' : 'border-gray-300 text-gray-700'}`}
        >
          <span className='flex-1'>{notice.text}</span>
          <button type='button' aria-label='Dismiss message' className='shrink-0 cursor-pointer text-gray-500 hover:text-black' onClick={() => setNotice(null)}>
            <X className='size-3.5' />
          </button>
        </div>
      )}
    </div>
  )
}

export default DesignFileControls
