'use client'

import { useEffect, useState } from 'react'
import { slotMap } from '@/lib/slot-map'
import { buildDesignModel, type DesignModel } from './design-model'
import { attachKeyTops, keyTops } from './key-tops'
import { buildTemplateModel, SHEETS, type SheetId, type TemplateModel } from './template-model'
import { parseSvg } from './tree'

export interface SvgModels {
  design: DesignModel
  templates: Record<SheetId, TemplateModel>
  /** The template files exactly as served, for export. */
  templateSources: Record<SheetId, string>
}

async function fetchText(file: string): Promise<string> {
  const res = await fetch(`/${file}`)
  if (!res.ok) throw new Error(`Failed to load ${file}: ${res.status}`)
  return res.text()
}

let pending: Promise<SvgModels> | null = null

/** Fetch and parse the three SVGs once per session; later calls reuse the result. */
export function loadSvgModels(): Promise<SvgModels> {
  pending ??= (async () => {
    const [designText, r12Text, r34Text] = await Promise.all([
      fetchText('FullPreview.svg'),
      fetchText(SHEETS['R1-R2'].file),
      fetchText(SHEETS['R3-R4'].file),
    ])
    const templates = {
      'R1-R2': buildTemplateModel(parseSvg(r12Text), 'R1-R2'),
      'R3-R4': buildTemplateModel(parseSvg(r34Text), 'R3-R4'),
    }
    const artwork = buildDesignModel(parseSvg(designText))
    return {
      // Each key carries its top face, which vertical alignment and snapping use.
      design: attachKeyTops(artwork, keyTops(artwork, templates, slotMap)),
      templates,
      templateSources: { 'R1-R2': r12Text, 'R3-R4': r34Text },
    }
  })()
  // Let a later mount retry after a failed load.
  pending.catch(() => { pending = null })
  return pending
}

export function useSvgModels(): { models: SvgModels | null; error: string | null } {
  const [models, setModels] = useState<SvgModels | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    loadSvgModels().then(
      loaded => { if (!cancelled) setModels(loaded) },
      (err: unknown) => { if (!cancelled) setError(err instanceof Error ? err.message : String(err)) },
    )
    return () => { cancelled = true }
  }, [])

  return { models, error }
}
