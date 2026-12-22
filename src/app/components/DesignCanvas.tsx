'use client'

import React, { useCallback, useId, useMemo, useRef, useState } from 'react'
import { BOARD_PICTURE_LAYER_ID, isBoardPictureSelected } from '@/lib/board-picture'
import { isLayerId } from '@/lib/layers'
import type { SnapGuide } from '@/lib/snapping'
import { DESIGN_PREFIX, type DesignLegend, type DesignModel } from '@/lib/svg/design-model'
import { numbers } from '@/lib/svg/geometry'
import { KEY_TOPS_LAYER_ID, type KeyTop } from '@/lib/svg/key-tops'
import { editorStore, useEditorStore } from '@/store/editor-store'
import { BoardPictureContext, BoardPictureDef } from './BoardPictureView'
import { KeyCap, KeyContent, KeySelectionOutline, KeyTopOutline } from './KeyViews'
import SvgNodeView from './SvgNodeView'
import { useLayerDrag } from './use-layer-drag'
import { useMarquee } from './use-marquee'
import { MAX_ZOOM, MIN_ZOOM, useCanvasZoom, ZOOM_STEP, type CanvasView } from './use-canvas-zoom'
import { SCREEN_STROKE_1, SCREEN_STROKE_2, SCREEN_STROKE_CSS, ZOOM_VARIABLE } from './screen-strokes'
import { Hand, Search, ZoomIn, ZoomOut } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ButtonGroup } from '@/components/ui/button-group'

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
  /** Each key's top face (key-tops.ts), drawn over the caps; none while the templates load. */
  tops?: ReadonlyMap<string, KeyTop>
}

/** The canvas content's transform for a view, and the zoom for SCREEN_STROKE_CSS. */
function zoomStyle(view: CanvasView): React.CSSProperties & Record<typeof ZOOM_VARIABLE, number> {
  return {
    transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
    transformOrigin: '0 0',
    [ZOOM_VARIABLE]: view.scale,
  }
}

/** The keycap tops, shown or hidden with their layer. They never take the pointer. */
function KeyTops({ model, tops }: { model: DesignModel; tops: ReadonlyMap<string, KeyTop> }) {
  const hidden = useEditorStore(s => s.hiddenIds.includes(KEY_TOPS_LAYER_ID))
  return (
    <g data-layer="key-tops" pointerEvents="none" style={{ display: hidden ? 'none' : undefined }}>
      {model.keys.map(key => {
        const top = tops.get(key.id)
        return top ? <KeyTopOutline key={key.id} keyModel={key} top={top} /> : null
      })}
    </g>
  )
}

/** The selected board picture (from its layer): when `part` is 'ghost', all of it, faint, under the keys, so where it lies past them shows; when 'outline', its edge. */
function SelectedBoardPicture({ refId, part }: { refId: string; part: 'ghost' | 'outline' }) {
  const box = useEditorStore(s => (
    isBoardPictureSelected(s.selection) && !s.hiddenIds.includes(BOARD_PICTURE_LAYER_ID) ? s.boardPicture?.box ?? null : null
  ))
  if (!box) return null
  if (part === 'ghost') return <use data-board-picture-ghost="" href={`#${refId}`} opacity={0.3} pointerEvents="none" />
  return (
    <rect
      data-board-picture-outline=""
      x={box.x} y={box.y} width={box.w} height={box.h}
      fill="none" stroke="#3b82f6" strokeWidth={2} strokeDasharray="8 4"
      className={SCREEN_STROKE_2} vectorEffect="non-scaling-stroke"
    />
  )
}

/** The snap lines a drag holds to (use-layer-drag.ts). */
function SnapGuides({ guides }: { guides: SnapGuide[] }) {
  if (guides.length === 0) return null
  return (
    <g data-layer="snap-guides" pointerEvents="none">
      {guides.map(g => (
        <line
          key={`${g.axis}:${g.at}`}
          data-snap-guide={g.axis}
          x1={g.axis === 'x' ? g.at : g.from} x2={g.axis === 'x' ? g.at : g.to}
          y1={g.axis === 'x' ? g.from : g.at} y2={g.axis === 'x' ? g.to : g.at}
          stroke="#ec4899" strokeWidth={1} className={SCREEN_STROKE_1} vectorEffect="non-scaling-stroke"
        />
      ))}
    </g>
  )
}

/**
 * The design page: the preview rendered from the parsed tree as per-key
 * components. Click selects a key, shift-click adds or removes one, a click
 * on empty canvas (on the board or anywhere around it) deselects, and a double-click edits a legend's text or
 * selects the icon or picture under the pointer. Dragging on a key moves its
 * artwork (see use-layer-drag.ts). The scroll wheel zooms; when zoomed, dragging
 * with Pan active, the middle button or Space pans (use-canvas-zoom.ts).
 */
const DesignCanvas = ({ model, tops }: DesignCanvasProps) => {
  const [editingId, setEditingId] = useState<string | null>(null)

  const paintOrder = useMemo(() => [...model.keys].sort((a, b) => a.docIndex - b.docIndex), [model])

  const { onPointerDown, consumeClick, guides } = useLayerDrag(model)
  const viewportRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const zoom = useCanvasZoom(viewportRef, contentRef)
  const { mode, zoomBy } = zoom
  const panCursor = mode === 'pan' || zoom.spaceHeld || zoom.grabbing
  const navigating = panCursor || mode === 'zoom'
  const consumePan = zoom.consumeClick
  const svgRef = useRef<SVGSVGElement>(null)
  const marquee = useMarquee(model, svgRef)
  const consumeMarquee = marquee.consumeClick
  const boardPictureId = useId()

  // On the whole canvas area, not only the board: a click on the empty space
  // around the keyboard deselects too.
  const handleClick = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    // The click that ends a drag, a pan or a selection box belongs to it.
    if (consumeClick() || consumePan() || consumeMarquee()) return
    // The inline legend editor keeps its own clicks.
    if (e.target instanceof Element && e.target.closest('input,textarea,button,select')) return
    if (mode === 'zoom') {
      const rect = e.currentTarget.getBoundingClientRect()
      zoomBy(e.altKey ? 1 / ZOOM_STEP : ZOOM_STEP, { x: e.clientX - rect.left, y: e.clientY - rect.top })
      return
    }
    const target = e.target instanceof Element ? e.target.closest('[data-key-id]') : null
    const keyId = target?.getAttribute('data-key-id')
    const { select, clearSelection } = editorStore.getState()
    if (!keyId) clearSelection()
    else select(keyId, e.shiftKey || e.ctrlKey || e.metaKey ? 'toggle' : 'replace')
  }, [consumeClick, consumePan, consumeMarquee, mode, zoomBy])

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
    <div className="relative flex flex-1 h-full overflow-hidden">
      {/* ── SVG Canvas ─────────────────────────────────────── */}
      <div
        ref={viewportRef}
        className="flex-1 flex items-center justify-center overflow-hidden"
        data-testid="design-viewport"
        onPointerDownCapture={zoom.onPointerDownCapture}
        onPointerDown={marquee.onPointerDown}
        onClick={mode === 'pan' ? undefined : handleClick}
        style={{
          cursor: zoom.grabbing ? 'grabbing' : panCursor ? 'grab' : mode === 'zoom' ? 'zoom-in' : undefined,
          touchAction: mode === 'pan' ? 'none' : undefined,
        }}
      >
        <div
          ref={contentRef}
          className="relative w-full"
          data-zoom={zoom.view.scale}
          style={zoomStyle(zoom.view)}
        >
          <svg
            ref={svgRef}
            xmlns="http://www.w3.org/2000/svg"
            viewBox={model.viewBox}
            className="block w-full h-auto select-none"
            data-testid="design-canvas"
            onPointerDown={onPointerDown}
            onDoubleClick={navigating ? undefined : handleDoubleClick}
            style={{ pointerEvents: navigating ? 'none' : undefined }}
          >
            <defs>
              <style>{model.css}</style>
              <style>{SCREEN_STROKE_CSS}</style>
              <BoardPictureDef id={boardPictureId} />
            </defs>
            <SelectedBoardPicture refId={boardPictureId} part="ghost" />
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
            <BoardPictureContext.Provider value={boardPictureId}>
              <g data-layer="legends">
                {model.keys.map(key => (
                  <KeyContent key={key.id} keyModel={key} interactive />
                ))}
              </g>
            </BoardPictureContext.Provider>
            <KeycapUnits model={model} />
            {/* Above everything on the keys (only the selection outlines are higher), so the face's edge shows over artwork. */}
            {tops && <KeyTops model={model} tops={tops} />}
            <g data-layer="selection" pointerEvents="none">
              {model.keys.map(key => (
                <KeySelectionOutline key={key.id} keyModel={key} />
              ))}
              <SelectedBoardPicture refId={boardPictureId} part="outline" />
              {marquee.box && (
                <rect
                  data-marquee=""
                  x={marquee.box.x} y={marquee.box.y} width={marquee.box.w} height={marquee.box.h}
                  fill="#3b82f6" fillOpacity={0.08} stroke="#3b82f6" strokeWidth={1}
                  className={SCREEN_STROKE_1} vectorEffect="non-scaling-stroke"
                />
              )}
            </g>
            <SnapGuides guides={guides} />
          </svg>
          {editingLegend && (
            <LegendEditor key={editingLegend.id} legend={editingLegend} model={model} onClose={() => setEditingId(null)} />
          )}
        </div>
      </div>
      <ButtonGroup className="absolute bottom-3 right-3 z-10 h-8 bg-white" aria-label="Zoom">
        <Button
          variant={mode === 'zoom' ? 'default' : 'outline'} size="sm" aria-pressed={mode === 'zoom'}
          title="Click to zoom in, Alt-click to zoom out" onClick={() => zoom.toggleMode('zoom')}
        >
          <Search /> Zoom
        </Button>
        <Button
          variant={mode === 'pan' ? 'default' : 'outline'} size="sm" aria-pressed={mode === 'pan'}
          title="Zoom in and drag to pan (or hold Space and drag)"
          disabled={zoom.view.scale <= MIN_ZOOM} onClick={() => zoom.toggleMode('pan')}
        >
          <Hand /> Pan
        </Button>
        <Button
          variant="outline" size="sm" aria-label="Zoom out" title="Zoom out (or scroll down)"
          disabled={zoom.view.scale <= MIN_ZOOM} onClick={() => zoom.zoomBy(1 / ZOOM_STEP)}
        >
          <ZoomOut />
        </Button>
        <Button
          variant="outline" size="sm" className="w-16 tabular-nums" aria-label="Fit to view"
          title="Fit the board to the view" onClick={zoom.fit}
        >
          {Math.round(zoom.view.scale * 100)}%
        </Button>
        <Button
          variant="outline" size="sm" aria-label="Zoom in" title="Zoom in (or scroll up)"
          disabled={zoom.view.scale >= MAX_ZOOM} onClick={() => zoom.zoomBy(ZOOM_STEP)}
        >
          <ZoomIn />
        </Button>
      </ButtonGroup>
    </div>
  )
}

export default DesignCanvas
