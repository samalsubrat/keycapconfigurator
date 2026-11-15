'use client'

import React, { memo } from 'react'
import { namespaceClass } from '@/lib/svg/css'
import { DESIGN_PREFIX, type DesignKey, type DesignLegend } from '@/lib/svg/design-model'
import { useEditorStore } from '@/store/editor-store'
import LegendView from './LegendView'
import SvgNodeView from './SvgNodeView'

// Per-key components. Each subscribes to its own slice of the store, so an
// edit re-renders only the keys it touches.

/** The keycap shape, filled with its override, theme or file colour. */
export const KeyCap = memo(function KeyCap({ keyModel }: { keyModel: DesignKey }) {
  const fill = useEditorStore(
    s => s.overrides[keyModel.id]?.fill ?? (keyModel.themeColor ? s.theme[keyModel.themeColor] : keyModel.fill),
  )
  return (
    <path
      data-key-id={keyModel.id}
      className={namespaceClass(keyModel.className, DESIGN_PREFIX)}
      d={keyModel.node.attrs.d}
      style={{ fill, cursor: 'pointer' }}
    />
  )
})

interface KeyContentProps {
  keyModel: DesignKey
  legends: DesignLegend[]
  /** Design page: clickable, with selection outlines. Template pages: neither. */
  interactive: boolean
}

/** Everything printed on a key: its icons and legends. */
export const KeyContent = memo(function KeyContent({ keyModel, legends, interactive }: KeyContentProps) {
  const hidden = useEditorStore(s => s.hiddenIds.includes(keyModel.id))
  return (
    <g
      data-key-id={keyModel.id}
      style={{ display: hidden ? 'none' : undefined, cursor: interactive ? 'pointer' : undefined }}
    >
      {keyModel.icons.map((icon, i) => (
        <SvgNodeView key={i} node={icon.node} prefix={DESIGN_PREFIX} />
      ))}
      {legends.map(legend => (
        <LegendView key={legend.id} legend={legend} keyModel={keyModel} showSelection={interactive} />
      ))}
    </g>
  )
})

/** Blue outline around a selected key. */
export const KeySelectionOutline = memo(function KeySelectionOutline({ keyModel }: { keyModel: DesignKey }) {
  const selected = useEditorStore(s => s.selection.includes(keyModel.id))
  if (!selected) return null
  const { x, y, w, h } = keyModel.box
  return (
    <rect
      data-selected-key={keyModel.id}
      x={x}
      y={y}
      width={w}
      height={h}
      rx={3}
      fill="none"
      stroke="#3b82f6"
      strokeWidth={2}
    />
  )
})
