'use client'

import React, { memo, useLayoutEffect, useRef } from 'react'
import { namespaceClass } from '@/lib/svg/css'
import { DESIGN_PREFIX, type DesignKey, type DesignLegend } from '@/lib/svg/design-model'
import { useFont } from '@/lib/fonts/font-store'
import { legendFontSpec } from '@/lib/fonts/legend-outline'
import { cssFontFamily, legendTransform } from '@/lib/selection'
import { useEditorStore } from '@/store/editor-store'
import { SCREEN_STROKE_2 } from './screen-strokes'

const OUTLINE_PAD = 4

interface LegendViewProps {
  legend: DesignLegend
  /** The key the legend sits on; rotation and flips pivot on its centre. */
  keyModel: DesignKey | undefined
  /** Draw the selection outline (design page only). */
  showSelection: boolean
}

/**
 * One legend, drawn from the parsed tree plus its overrides. Subscribes to
 * its own slice of the store, so editing one legend re-renders only that one.
 * Used on the design page and, unchanged, inside template slots.
 */
const LegendView = memo(function LegendView({ legend, keyModel, showSelection }: LegendViewProps) {
  const override = useEditorStore(s => s.overrides[legend.id])
  const themeFamily = useEditorStore(s => s.theme.fontFamily)
  const themeWeight = useEditorStore(s => s.theme.fontWeight)
  const hidden = useEditorStore(s => s.hiddenIds.includes(legend.id))
  const selected = useEditorStore(s => showSelection && s.selection.includes(legend.id))

  const textRef = useRef<SVGTextElement>(null)
  const outlineRef = useRef<SVGRectElement>(null)

  // Fit the selection outline to the rendered text. Measured from the DOM
  // after every render, because the box depends on font, size and content.
  useLayoutEffect(() => {
    const text = textRef.current
    const outline = outlineRef.current
    if (!text || !outline || typeof text.getBBox !== 'function') return
    try {
      const box = text.getBBox()
      outline.setAttribute('x', String(box.x - OUTLINE_PAD))
      outline.setAttribute('y', String(box.y - OUTLINE_PAD))
      outline.setAttribute('width', String(box.width + OUTLINE_PAD * 2))
      outline.setAttribute('height', String(box.height + OUTLINE_PAD * 2))
    } catch {
      // getBBox throws for text that is not rendered.
    }
  })

  const transform = legendTransform(legend, keyModel, override)
  // The theme's font, or the font of the legend's language (a script font), or its override.
  const { family, weight, style: fontStyle } = legendFontSpec(legend, override, { fontFamily: themeFamily, fontWeight: themeWeight })
  // Load the exact font file this legend uses, so the screen matches the export.
  useFont(family, weight, fontStyle)

  const style: React.CSSProperties = {
    fontFamily: cssFontFamily(family),
    fontWeight: weight,
  }
  // A sub-legend ends at its x (against the key's right edge).
  if (legend.textAnchor === 'end') style.textAnchor = 'end'
  if (override?.fontSize !== undefined) style.fontSize = `${override.fontSize}px`
  // A legend added in the editor has no class, so no stylesheet rule sizes it.
  else if (legend.className === '' && legend.fontSize !== null) style.fontSize = `${legend.fontSize}px`
  if (override?.fontStyle !== undefined) style.fontStyle = override.fontStyle
  if (override?.fill !== undefined) style.fill = override.fill
  if (override?.opacity !== undefined) style.fillOpacity = override.opacity / 100
  if (hidden) style.display = 'none'

  const spans = legend.node.children.filter(child => child.tag === 'tspan')
  // Same tspans as legend.spans (built from the same children, in order).
  const flows = legend.spans.map(span => span.flows)

  return (
    <>
      {selected && !hidden && (
        <rect
          ref={outlineRef}
          data-outline-for={legend.id}
          transform={transform}
          rx={3}
          fill="none"
          stroke="#3b82f6"
          strokeWidth={2}
          vectorEffect="non-scaling-stroke"
          className={SCREEN_STROKE_2}
          pointerEvents="none"
        />
      )}
      <text
        ref={textRef}
        data-legend-id={legend.id}
        className={namespaceClass(legend.className, DESIGN_PREFIX)}
        transform={transform}
        style={style}
      >
        {override?.text !== undefined ? (
          <tspan x="0" y="0">{override.text}</tspan>
        ) : spans.length > 0 ? (
          spans.map((span, i) => (
            // A span that continues its line has no x/y of its own, so the
            // browser draws it from where the previous span ends (LegendSpan.flows).
            <tspan
              key={i}
              x={flows[i] ? undefined : span.attrs.x}
              y={flows[i] ? undefined : span.attrs.y}
              className={namespaceClass(span.attrs.class, DESIGN_PREFIX)}
            >
              {span.text}
            </tspan>
          ))
        ) : (
          legend.node.text
        )}
      </text>
    </>
  )
})

export default LegendView
