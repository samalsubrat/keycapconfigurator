import React, { createElement } from 'react'
import type { IconNode } from '@/lib/icons/lucide'

/**
 * Lucide's presentation, in the icon's 24-unit grid: strokes in the current
 * colour, no fill (a few shapes set fill="currentColor" themselves). Shared
 * by the canvas and the picker; the export writes the same values.
 */
export const LUCIDE_PRESENTATION = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const

/** The shapes of one lucide icon, without a wrapper. */
export function LucideShapes({ node }: { node: IconNode }) {
  return (
    <>
      {node.map(([tag, attrs], i) => {
        // lucide's own `key` is a React key hint, not an SVG attribute.
        const shapeAttrs = Object.fromEntries(Object.entries(attrs).filter(([name]) => name !== 'key'))
        return createElement(tag, { key: i, ...shapeAttrs })
      })}
    </>
  )
}

/** A lucide icon as a standalone 24×24 SVG (the picker's previews). */
export function LucidePreview({ node, size = 20 }: { node: IconNode; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" {...LUCIDE_PRESENTATION}>
      <LucideShapes node={node} />
    </svg>
  )
}
