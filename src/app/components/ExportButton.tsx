'use client'

import React, { useState } from 'react'
import { Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { BOARD_PICTURE_LAYER_ID, boardPictureSlices } from '@/lib/board-picture'
import { ExportError, exportTemplateSvg, fontsNeeded, iconsNeeded, keysExported, shapingNeeded } from '@/lib/export/export-template'
import { ensureShaper } from '@/lib/fonts/shaping'
import { ensureFont, getLoadedFont } from '@/lib/fonts/font-store'
import { ensureIcon, getLoadedIcon } from '@/lib/icons/lucide'
import { composeDesign } from '@/lib/layers'
import { slotMap } from '@/lib/slot-map'
import type { SheetId } from '@/lib/svg/template-model'
import type { SvgModels } from '@/lib/svg/use-svg-models'
import { editorStore } from '@/store/editor-store'

function download(svg: string, filename: string): void {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

/** Exports the sheet with every legend outlined, after loading the fonts and icons it needs. `models` holds the parsed artwork. */
const ExportButton = ({ models, sheet }: { models: SvgModels; sheet: SheetId }) => {
  const [busy, setBusy] = useState(false)
  const [problems, setProblems] = useState<string[]>([])

  const run = async () => {
    setBusy(true)
    setProblems([])
    try {
      const { overrides, theme, layers, keyboard, hiddenIds, boardPicture } = editorStore.getState()
      const input = {
        source: models.templateSources[sheet],
        template: models.templates[sheet],
        // The document as it is now: the artwork with its language, sub-legends and layer changes.
        design: composeDesign(models.design, layers, keyboard),
        slotMap,
        overrides,
        theme,
        hiddenIds: new Set(hiddenIds),
        fontOf: getLoadedFont,
        iconOf: getLoadedIcon,
      }
      const results = await Promise.allSettled([
        ...fontsNeeded(input).map(f => ensureFont(f.family, f.weight, f.style)),
        ...iconsNeeded(input).map(name => ensureIcon(name)),
        // Text in scripts that need shaping (Indic, Arabic, Thai, …) is outlined with HarfBuzz.
        ...(shapingNeeded(input) ? [ensureShaper()] : []),
      ])
      const failed = results.flatMap(r => (r.status === 'rejected' ? [r.reason instanceof Error ? r.reason.message : String(r.reason)] : []))
      if (failed.length > 0) {
        setProblems(failed.map(m => `Not available: ${m}`))
        return
      }
      // Each key's piece of the board picture, cut from it at its own resolution.
      let boardSlices: Awaited<ReturnType<typeof boardPictureSlices>> | undefined
      if (boardPicture && !hiddenIds.includes(BOARD_PICTURE_LAYER_ID)) {
        try {
          boardSlices = await boardPictureSlices(boardPicture, keysExported(input))
        } catch (err) {
          setProblems([`The board picture could not be cut into keys: ${err instanceof Error ? err.message : String(err)}`])
          return
        }
      }
      download(exportTemplateSvg({ ...input, boardSlices }), `${sheet}-legends.svg`)
    } catch (err) {
      setProblems(err instanceof ExportError ? err.problems : [err instanceof Error ? err.message : String(err)])
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button size="sm" onClick={() => { void run() }} disabled={busy}>
        <Download /> {busy ? 'Exporting…' : 'Export SVG'}
      </Button>
      {problems.length > 0 && (
        <ul role="alert" className="max-w-md rounded-md border border-destructive/40 bg-white p-2 text-xs text-destructive shadow-sm">
          {problems.slice(0, 8).map((p, i) => <li key={i}>{p}</li>)}
          {problems.length > 8 && <li>…and {problems.length - 8} more</li>}
        </ul>
      )}
    </div>
  )
}

export default ExportButton
