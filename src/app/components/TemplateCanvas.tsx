'use client'

import React, { memo, useMemo } from 'react'
import { slotMap } from '@/lib/slot-map'
import { resolveSelection } from '@/lib/selection'
import type { DesignLegend, DesignModel } from '@/lib/svg/design-model'
import { grow } from '@/lib/svg/geometry'
import { placeOnTemplate, type SlotPlacement } from '@/lib/svg/template-placement'
import { groupLayerId, SHEETS, type TemplateModel, type TemplateSlot } from '@/lib/svg/template-model'
import type { SvgNode } from '@/lib/svg/tree'
import { useEditorStore } from '@/store/editor-store'
import { KeyContent } from './KeyViews'
import SvgNodeView from './SvgNodeView'

const NO_LEGENDS: DesignLegend[] = []

/** A top-level template group (grid, registration marks, …), hidden with its layer. */
const TemplateGroup = memo(function TemplateGroup({ node, layerId, prefix }: { node: SvgNode; layerId: string; prefix: string }) {
  const hidden = useEditorStore(s => s.hiddenIds.includes(layerId))
  return (
    <g data-layer-id={layerId} style={{ display: hidden ? 'none' : undefined }}>
      <SvgNodeView node={node} prefix={prefix} />
    </g>
  )
})

/** One slot rect from the template's colours group. */
const SlotRect = memo(function SlotRect({ slot, prefix }: { slot: TemplateSlot; prefix: string }) {
  const hidden = useEditorStore(s => s.hiddenIds.includes(slot.id))
  return (
    <g data-slot-rect={slot.id} style={{ display: hidden ? 'none' : undefined }}>
      <SvgNodeView node={slot.node} prefix={prefix} />
    </g>
  )
})

/** The design content of one key, carried into its slot. */
const SlotContent = memo(function SlotContent({ placement, legends }: { placement: SlotPlacement; legends: DesignLegend[] }) {
  const hidden = useEditorStore(s => s.hiddenIds.includes(placement.slot.id))
  return (
    <g
      data-slot-id={placement.slot.id}
      data-key-id={placement.key.id}
      transform={`translate(${placement.dx} ${placement.dy})`}
      style={{ display: hidden ? 'none' : undefined }}
    >
      <KeyContent keyModel={placement.key} legends={legends} interactive={false} />
    </g>
  )
})

interface TemplateCanvasProps {
  design: DesignModel
  template: TemplateModel
}

/**
 * A manufacturing template page. Read-only, and a derived view: the template
 * artwork comes from the parsed file, the legends come from the design model
 * and overrides through the slot map. Nothing is stored per template.
 */
const TemplateCanvas = ({ design, template }: TemplateCanvasProps) => {
  const prefix = SHEETS[template.sheet].prefix
  const selection = useEditorStore(s => s.selection)
  const slotsLayerHidden = useEditorStore(s => s.hiddenIds.includes(`${template.sheet}:slots`))

  const placements = useMemo(() => placeOnTemplate(design, template, slotMap), [design, template])
  const legendsByKey = useMemo(() => {
    const map = new Map<string, DesignLegend[]>()
    for (const { key } of placements) {
      map.set(key.id, key.legendIds.flatMap(id => {
        const legend = design.legendById.get(id)
        return legend ? [legend] : []
      }))
    }
    return map
  }, [design, placements])

  // Slots of the selected design keys that live on this sheet.
  const highlighted = useMemo(() => {
    const slots: TemplateSlot[] = []
    for (const key of resolveSelection(design, selection).keys) {
      const ref = slotMap[key.id]
      const slot = ref && ref.sheet === template.sheet ? template.slotById.get(ref.slotId) : undefined
      if (slot) slots.push(slot)
    }
    return slots
  }, [design, template, selection])

  return (
    <div className="h-full">
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox={template.viewBox}
        className="block w-full h-full"
        data-testid={`template-canvas-${template.sheet}`}
      >
        <defs>
          <style>{template.css}</style>
          {/* The legends keep their design classes, so the design stylesheet comes along (namespaced). */}
          <style>{design.css}</style>
        </defs>

        {template.groups.map(group => {
          if (group !== template.colorsGroup) {
            return <TemplateGroup key={group.attrs.id} node={group} layerId={groupLayerId(template.sheet, group)} prefix={prefix} />
          }
          return (
            <g key={group.attrs.id} data-layer-id={`${template.sheet}:slots`}>
              {template.slots.map(slot => (
                <SlotRect key={slot.id} slot={slot} prefix={prefix} />
              ))}
              <g style={{ display: slotsLayerHidden ? 'none' : undefined }}>
                {group.children.filter(node => node.tag !== 'rect').map((node, i) => (
                  <SvgNodeView key={i} node={node} prefix={prefix} />
                ))}
              </g>
            </g>
          )
        })}

        <g data-layer="legends">
          {placements.map(placement => (
            <SlotContent key={placement.key.id} placement={placement} legends={legendsByKey.get(placement.key.id) ?? NO_LEGENDS} />
          ))}
        </g>

        <g data-layer="selection" pointerEvents="none">
          {highlighted.map(slot => {
            const outer = grow(slot.box, slot.strokeWidth / 2)
            return (
              <rect
                key={slot.id}
                data-highlighted-slot={slot.id}
                x={outer.x}
                y={outer.y}
                width={outer.w}
                height={outer.h}
                rx={Number(slot.node.attrs.rx ?? 0) + slot.strokeWidth / 2}
                fill="none"
                stroke="#3b82f6"
                strokeWidth={3}
              />
            )
          })}
        </g>
      </svg>
    </div>
  )
}

export default TemplateCanvas
