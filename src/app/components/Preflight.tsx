'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, Loader2, XCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { getLoadedFont, useFontStore } from '@/lib/fonts/font-store'
import { legendRuns, runsNeedShaping } from '@/lib/fonts/legend-outline'
import { useShaper } from '@/lib/fonts/shaping'
import { isLayerId } from '@/lib/layers'
import { preflight, type PreflightIssue, type PreflightResult } from '@/lib/preflight'
import type { DesignModel } from '@/lib/svg/design-model'
import type { KeyTop } from '@/lib/svg/key-tops'
import { editorStore, useEditorStore } from '@/store/editor-store'

/** Wait this long after the last edit before checking again, so dragging stays smooth. */
export const PREFLIGHT_DELAY_MS = 250

function usePreflight(design: DesignModel, tops: ReadonlyMap<string, KeyTop> | null): PreflightResult | null {
  const overrides = useEditorStore(s => s.overrides)
  const theme = useEditorStore(s => s.theme)
  const hidden = useEditorStore(s => s.hiddenIds)
  const boardPicture = useEditorStore(s => s.boardPicture)
  const fontStatus = useFontStore(s => s.variants)
  const needsShaper = useMemo(() => design.legends.some(l => runsNeedShaping(legendRuns(l, overrides[l.id]))), [design, overrides])
  const shaper = useShaper(needsShaper)
  const [result, setResult] = useState<PreflightResult | null>(null)

  useEffect(() => {
    if (!tops) return
    const timer = setTimeout(() => {
      setResult(preflight({
        design, overrides, theme, hiddenIds: new Set(hidden), tops, boardPicture,
        fontOf: getLoadedFont, fontStatus, shaperReady: shaper.ready,
      }))
    }, PREFLIGHT_DELAY_MS)
    return () => clearTimeout(timer)
  }, [design, tops, overrides, theme, hidden, boardPicture, fontStatus, shaper.ready])

  return result
}

const SEVERITY_ICON = { error: XCircle, warning: AlertTriangle } as const

/**
 * Print preflight (src/lib/preflight.ts): a badge that says whether the
 * design is ready to print, and a list of what to fix. Picking an issue
 * selects the element it is about.
 */
const Preflight = ({ design, tops }: { design: DesignModel; tops: ReadonlyMap<string, KeyTop> | null }) => {
  const result = usePreflight(design, tops)
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  // Close on a click elsewhere, or on Escape.
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => { if (!rootRef.current?.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const errors = result?.issues.filter(i => i.severity === 'error').length ?? 0
  const warnings = (result?.issues.length ?? 0) - errors
  const checking = result === null || (result.pending > 0 && result.issues.length === 0)

  const [Icon, label, tone] = checking
    ? [Loader2, 'Checking print…', 'text-gray-600']
    : errors > 0
      ? [XCircle, `${errors} print problem${errors === 1 ? '' : 's'}${warnings > 0 ? ` · ${warnings} to check` : ''}`, 'text-red-600']
      : warnings > 0
        ? [AlertTriangle, `${warnings} to check before printing`, 'text-amber-600']
        : [CheckCircle2, 'Print-ready', 'text-emerald-600']

  const pick = (issue: PreflightIssue) => {
    if (isLayerId(design, issue.elementId)) editorStore.getState().select(issue.elementId)
  }

  return (
    <div ref={rootRef} className='relative' data-testid='preflight'>
      <Button
        variant='outline' size='sm' className={`bg-white ${tone}`}
        aria-expanded={open} aria-haspopup='dialog'
        title='Checks what would print badly: missing glyphs, artwork off the keycap top, low contrast, low-resolution pictures'
        onClick={() => setOpen(o => !o)}
      >
        <Icon className={checking ? 'animate-spin' : undefined} /> {label}
      </Button>
      {open && (
        <div role='dialog' aria-label='Print preflight' className='absolute left-0 top-10 z-30 w-96 max-h-[60vh] overflow-y-auto rounded-md border border-gray-300 bg-white p-2 text-sm shadow-lg'>
          <p className='px-1 pb-2 text-xs text-muted-foreground'>
            {result?.issues.length
              ? 'Click an issue to select what it is about. Problems stop the export; the rest print, but may not look as intended.'
              : checking ? 'Waiting for fonts…' : 'Nothing would print badly: every glyph exists, artwork stays on the keycap tops, legends stand out and pictures are sharp.'}
            {result && result.pending > 0 && ` ${result.pending} legend${result.pending === 1 ? '' : 's'} still waiting for fonts.`}
          </p>
          <ul className='space-y-0.5'>
            {result?.issues.map(issue => {
              const SeverityIcon = SEVERITY_ICON[issue.severity]
              return (
                <li key={issue.id}>
                  <button
                    type='button'
                    data-issue={issue.kind}
                    className='flex w-full cursor-pointer items-start gap-2 rounded-sm px-1 py-1 text-left hover:bg-gray-100'
                    onClick={() => pick(issue)}
                  >
                    <SeverityIcon className={`mt-0.5 size-4 shrink-0 ${issue.severity === 'error' ? 'text-red-600' : 'text-amber-600'}`} aria-label={issue.severity} />
                    <span>{issue.message}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </div>
  )
}

export default Preflight
