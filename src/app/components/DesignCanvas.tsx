'use client'

import React, { useCallback, useMemo, useRef, useState } from 'react'
import { isLayerId } from '@/lib/layers'
import { DESIGN_PREFIX, type DesignLegend, type DesignModel } from '@/lib/svg/design-model'
import { numbers } from '@/lib/svg/geometry'
import { editorStore, useEditorStore } from '@/store/editor-store'
import { KeyCap, KeyContent, KeySelectionOutline } from './KeyViews'
import SvgNodeView from './SvgNodeView'
import { useLayerDrag } from './use-layer-drag'

// ── Inline legend editor ────────────────────────────────────
interface LegendEditorProps {
  legend: DesignLegend
  model: DesignModel
  onClose: () => void
}

/** Text input laid over the legend's key; Enter or blur commits, Escape cancels. */
function LegendEditor({ legend, model, onClose }: LegendEditorProps) {
  const current = useEditorStore(s => s.overrides[legend.id]?.text) ?? legend.text
  const [value, setValue] = useState(current)
  const closed = useRef(false)

  const finish = (commit: boolean) => {
    if (closed.current) return
    closed.current = true
    if (commit && value !== current) {
      // Going back to the file's own text removes the override, which also
      // restores the original letter spacing.
      editorStore.getState().setOverride([legend.id], { text: value === legend.text ? undefined : value })
    }
    onClose()
  }

  const [vx, vy, vw, vh] = numbers(model.viewBox)
  const key = legend.keyId ? model.keyById.get(legend.keyId) : undefined
  const box = key?.box ?? { x: legend.anchor.x - 20, y: legend.anchor.y - 20, w: 60, h: 30 }

  return (
    <input
      aria-label="Legend text"
      autoFocus
      value={value}
      onChange={e => setValue(e.target.value)}
      onFocus={e => e.target.select()}
      onBlur={() => finish(true)}
      onKeyDown={e => {
        if (e.key === 'Enter') finish(true)
        else if (e.key === 'Escape') finish(false)
        e.stopPropagation()
      }}
      className="absolute z-10 rounded-sm border border-blue-500 bg-white px-1 text-center text-sm text-black outline-none"
      style={{
        left: `${((box.x - vx) / vw) * 100}%`,
        top: `${((box.y - vy) / vh) * 100}%`,
        width: `${(box.w / vw) * 100}%`,
        height: `${(box.h / vh) * 100}%`,
      }}
    />
  )
}

// ── Keycap units overlay ────────────────────────────────────
/** Each key's derived size ("1.25u", "1 × 2u") in its bottom-right corner. */
function KeycapUnits({ model }: { model: DesignModel }) {
  const show = useEditorStore(s => s.showKeycapUnits)
  if (!show) return null
  return (
    <g data-layer="keycap-units" pointerEvents="none" fill="#6b7280" fontSize={7} fontFamily="Inter, sans-serif" textAnchor="end">
      {model.keys.map(key => (
        <text key={key.id} data-units-for={key.id} x={key.box.x + key.box.w - 3} y={key.box.y + key.box.h - 3}>
          {key.hUnits === 1 ? `${key.wUnits}u` : `${key.wUnits} × ${key.hUnits}u`}
        </text>
      ))}
    </g>
  )
}

// ── Design canvas ───────────────────────────────────────────
interface DesignCanvasProps {
  model: DesignModel
}

/**
 * The design page: the preview rendered from the parsed tree as per-key
 * components. Click selects a key, shift-click adds or removes one, a click
 * on empty canvas deselects, and a double-click edits a legend's text or
 * selects the icon or picture under the pointer. Dragging on a key moves its
 * artwork (see use-layer-drag.ts).
 */
const DesignCanvas = ({ model }: DesignCanvasProps) => {
  const [editingId, setEditingId] = useState<string | null>(null)

  const paintOrder = useMemo(() => [...model.keys].sort((a, b) => a.docIndex - b.docIndex), [model])

  const { onPointerDown, consumeClick } = useLayerDrag(model)

  const handleClick = useCallback((e: React.MouseEvent<SVGSVGElement>) => {
    // The click that ends a drag belongs to the drag.
    if (consumeClick()) return
    const target = e.target instanceof Element ? e.target.closest('[data-key-id]') : null
    const keyId = target?.getAttribute('data-key-id')
    const { select, clearSelection } = editorStore.getState()
    if (!keyId) clearSelection()
    else select(keyId, e.shiftKey || e.ctrlKey || e.metaKey ? 'toggle' : 'replace')
  }, [consumeClick])

  const handleDoubleClick = useCallback((e: React.MouseEvent<SVGSVGElement>) => {
    if (!(e.target instanceof Element)) return
    // An icon or a picture has no text to edit: double-clicking selects that one layer.
    const artwork = e.target.closest('[data-icon-id],[data-image-id]')
    const artworkId = artwork?.getAttribute('data-icon-id') ?? artwork?.getAttribute('data-image-id')
    if (artworkId && isLayerId(model, artworkId)) {
      editorStore.getState().select(artworkId)
      return
    }
    let legendId = e.target.closest('[data-legend-id]')?.getAttribute('data-legend-id') ?? null
    const keyId = e.target.closest('[data-key-id]')?.getAttribute('data-key-id')
    const key = keyId ? model.keyById.get(keyId) : undefined
    // Double-clicking the cap of a single-legend key edits that legend.
    if (!legendId && key?.legendIds.length === 1) legendId = key.legendIds[0]
    if (!legendId) return
    // On a key with several legends, narrow the selection to the one being edited.
    if (key && key.legendIds.length > 1) editorStore.getState().select(legendId)
    setEditingId(legendId)
  }, [model])

  const editingLegend = editingId ? model.legendById.get(editingId) : undefined

  return (
    <div className="flex flex-1 h-full overflow-hidden">
      {/* ── SVG Canvas ─────────────────────────────────────── */}
      <div className="flex-1 flex items-center justify-center overflow-auto">
        <div className="relative w-full">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox={model.viewBox}
            className="block w-full h-auto select-none"
            data-testid="design-canvas"
            onPointerDown={onPointerDown}
            onClick={handleClick}
            onDoubleClick={handleDoubleClick}
          >
            <defs>
              <style>{model.css}</style>
            </defs>
            <g data-layer="keys">
              {paintOrder.map(key => (
                <KeyCap key={key.id} keyModel={key} />
              ))}
              <g pointerEvents="none">
                {model.keyGroupExtras.map((node, i) => (
                  <SvgNodeView key={i} node={node} prefix={DESIGN_PREFIX} />
                ))}
              </g>
            </g>
            <g data-layer="frame" pointerEvents="none">
              {model.otherGroups.map((node, i) => (
                <SvgNodeView key={i} node={node} prefix={DESIGN_PREFIX} />
              ))}
            </g>
            <g data-layer="legends">
              {model.keys.map(key => (
                <KeyContent key={key.id} keyModel={key} interactive />
              ))}
            </g>
            <KeycapUnits model={model} />
            <g data-layer="selection" pointerEvents="none">
              {model.keys.map(key => (
                <KeySelectionOutline key={key.id} keyModel={key} />
              ))}
            </g>
          </svg>
          {editingLegend && (
            <LegendEditor key={editingLegend.id} legend={editingLegend} model={model} onClose={() => setEditingId(null)} />
          )}
        </div>
      </div>
    </div>
  )
}

export default DesignCanvas
