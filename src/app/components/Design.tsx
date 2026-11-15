'use client'

import React from 'react'
import InlineSVG, { type SVGTheme } from './InlineSVG'
import { type LayerNode, type ElementOverrides } from '../types'

// ── Props ───────────────────────────────────────────────────
interface DesignProps {
  onLayersExtracted?: (layers: LayerNode[]) => void
  hiddenElementIds?: Set<string>
  theme: SVGTheme
  selectedKeycapId?: string | null
  elementOverrides?: ElementOverrides
  onKeycapDoubleClick?: (elementId: string) => void
  onCanvasClick?: () => void
}

// ── Design Component ────────────────────────────────────────
const Design = ({
  onLayersExtracted, hiddenElementIds, theme,
  selectedKeycapId, elementOverrides,
  onKeycapDoubleClick, onCanvasClick,
}: DesignProps) => {
  return (
    <div className="flex flex-1 h-full overflow-hidden">
      {/* ── SVG Canvas ─────────────────────────────────────── */}
      <div className="flex-1 flex items-center justify-center overflow-auto">
        <InlineSVG
          src="/FullPreview.svg"
          theme={theme}
          className="w-full"
          hiddenElementIds={hiddenElementIds}
          selectedKeycapId={selectedKeycapId}
          elementOverrides={elementOverrides}
          onLayersExtracted={onLayersExtracted}
          onKeycapDoubleClick={onKeycapDoubleClick}
          onCanvasClick={onCanvasClick}
        />
      </div>
    </div>
  )
}

export default Design
