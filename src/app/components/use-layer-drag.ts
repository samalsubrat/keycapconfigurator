'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { boardBounds, isBoardPictureSelected, setBoardPictureBox, BOARD_PICTURE_LAYER_ID } from '@/lib/board-picture'
import { getLoadedFont } from '@/lib/fonts/font-store'
import { groupArtwork, measureGroups } from '@/lib/legend-geometry'
import { resolveSelection } from '@/lib/selection'
import { areaSnapLines, keySnapLines, SNAP_PX, snapMove, type SnapGuide, type SnapLine } from '@/lib/snapping'
import type { DesignModel } from '@/lib/svg/design-model'
import { numbers, type Box } from '@/lib/svg/geometry'
import { editorStore } from '@/store/editor-store'

/**
 * Dragging on the design canvas.
 *
 * Pressing on a key and moving the pointer moves artwork by the same
 * distance, through the same `dx` / `dy` overrides the X / Y fields and the
 * arrow keys write:
 *
 * - On a key the selection touches, the drag moves what is selected: a
 *   selected key's whole artwork, or just the selected layers.
 * - On any other key, the drag selects that key first and moves its artwork.
 * - While the board picture is selected (from its layer), a drag on any key
 *   moves the board picture instead.
 *
 * The artwork of the key under the pointer snaps to that key's Align lines
 * (insets and centre), the board picture to the board's edges and centre
 * (src/lib/snapping.ts); guides show the line it holds to. Alt turns snapping
 * off. Shift keeps the move on one axis. Escape cancels it. A drag is one
 * undo step, however long it takes. A press that never moves further than
 * DRAG_THRESHOLD_PX stays a click.
 */

/** Pointer travel, in screen pixels, before a press becomes a drag. */
export const DRAG_THRESHOLD_PX = 3

const round3 = (n: number): number => Math.round(n * 1000) / 1000

/** SVG units per screen pixel for an SVG drawn to fit its box (the default, "meet"). 1 where it has no size. */
export function unitsPerPixel(viewBox: string, rect: { width: number; height: number }): number {
  const [, , vw, vh] = numbers(viewBox)
  if (!(rect.width > 0) || !(rect.height > 0) || !(vw > 0) || !(vh > 0)) return 1
  return Math.max(vw / rect.width, vh / rect.height)
}

/** What a drag moves, fixed when it starts. */
type Moving =
  | {
    kind: 'artwork'
    ids: string[]
    start: Map<string, { dx: number; dy: number }>
    /** The pressed key's artwork as it was, and the lines it snaps to; null when it cannot be measured yet (fonts loading). */
    snap: { box: Box; lines: { x: SnapLine[]; y: SnapLine[] }; span: Box } | null
    step: string
  }
  | { kind: 'board'; start: Box; lines: { x: SnapLine[]; y: SnapLine[] }; span: Box; step: string }

interface Press {
  pointerId: number
  x: number
  y: number
  keyId: string
  model: DesignModel
  /** SVG units per screen pixel, fixed when the press began. */
  scale: number
  /** Set once the pointer has travelled past the threshold. */
  drag: Moving | null
}

let gestures = 0

export interface LayerDrag {
  /** For the canvas <svg>. */
  onPointerDown: (e: React.PointerEvent<SVGSVGElement>) => void
  /** True for the click that ends a drag, which must not change the selection. Resets itself. */
  consumeClick: () => boolean
  /** Snap lines the dragged artwork holds to right now, to draw. */
  guides: SnapGuide[]
}

const sameGuides = (a: SnapGuide[], b: SnapGuide[]): boolean =>
  a.length === b.length && a.every((g, i) => g.axis === b[i].axis && g.at === b[i].at && g.from === b[i].from && g.to === b[i].to)

export function useLayerDrag(model: DesignModel): LayerDrag {
  const press = useRef<Press | null>(null)
  const dragged = useRef(false)
  const release = useRef<(() => void) | null>(null)
  const [guides, setGuides] = useState<SnapGuide[]>([])
  const shownGuides = useRef<SnapGuide[]>([])
  const showGuides = useCallback((next: SnapGuide[]) => {
    if (sameGuides(shownGuides.current, next)) return
    shownGuides.current = next
    setGuides(next)
  }, [])

  // Stop listening if the canvas goes away mid-press (page switch).
  useEffect(() => () => release.current?.(), [])

  const onPointerDown = useCallback((e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 || press.current || !(e.target instanceof Element)) return
    const keyId = e.target.closest('[data-key-id]')?.getAttribute('data-key-id')
    if (!keyId || !model.keyById.has(keyId)) return
    const current: Press = {
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      keyId,
      model,
      scale: unitsPerPixel(model.viewBox, e.currentTarget.getBoundingClientRect()),
      drag: null,
    }
    press.current = current

    const begin = (): Moving => {
      const store = editorStore.getState()
      const step = `drag:${++gestures}`
      const board = store.boardPicture
      if (board && isBoardPictureSelected(store.selection) && !store.hiddenIds.includes(BOARD_PICTURE_LAYER_ID)) {
        const bounds = boardBounds(current.model)
        return { kind: 'board', start: { ...board.box }, lines: areaSnapLines(bounds), span: bounds, step }
      }
      let resolved = resolveSelection(current.model, store.selection)
      if (!resolved.keys.some(key => key.id === current.keyId)) {
        store.select(current.keyId)
        resolved = resolveSelection(current.model, [current.keyId])
      }
      const ids = [...resolved.legends, ...resolved.icons, ...resolved.images].map(item => item.id)
      const { overrides, theme } = editorStore.getState()
      const start = new Map(ids.map(id => [id, { dx: overrides[id]?.dx ?? 0, dy: overrides[id]?.dy ?? 0 }]))
      // The pressed key's moving artwork snaps to that key's lines.
      const key = current.model.keyById.get(current.keyId)
      const onKey = (item: { keyId: string | null }) => item.keyId === current.keyId
      const lead = key ? groupArtwork(current.model, resolved.legends.filter(onKey), resolved.icons.filter(onKey), resolved.images.filter(onKey)) : []
      const measured = measureGroups(lead, overrides, theme, getLoadedFont)
      const snap = key && measured.ok ? { box: measured.groups[0].box, lines: keySnapLines(key.box), span: key.box } : null
      return { kind: 'artwork', ids, start, snap, step }
    }

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== current.pointerId) return
      const px = ev.clientX - current.x, py = ev.clientY - current.y
      if (!current.drag) {
        if (Math.hypot(px, py) < DRAG_THRESHOLD_PX) return
        current.drag = begin()
      }
      const drag = current.drag
      // Shift keeps the move on the axis the pointer has travelled further along.
      const along = ev.shiftKey ? (Math.abs(px) >= Math.abs(py) ? 'x' : 'y') : null
      const locked = along === 'x' ? 'y' : along === 'y' ? 'x' : null
      const move = { dx: locked === 'x' ? 0 : px * current.scale, dy: locked === 'y' ? 0 : py * current.scale }
      const threshold = SNAP_PX * current.scale

      if (drag.kind === 'board') {
        const snapped = ev.altKey ? { ...move, guides: [] } : snapMove(drag.start, move, drag.lines, threshold, drag.span, locked)
        showGuides(snapped.guides)
        setBoardPictureBox(editorStore, { ...drag.start, x: drag.start.x + snapped.dx, y: drag.start.y + snapped.dy }, { coalesceKey: drag.step, gesture: true })
        return
      }
      if (drag.ids.length === 0) return
      const snapped = drag.snap && !ev.altKey
        ? snapMove(drag.snap.box, move, drag.snap.lines, threshold, drag.snap.span, locked)
        : { ...move, guides: [] }
      showGuides(snapped.guides)
      editorStore.getState().updateOverrides(
        drag.ids,
        (_override, id) => {
          const from = drag.start.get(id) ?? { dx: 0, dy: 0 }
          return { dx: round3(from.dx + snapped.dx), dy: round3(from.dy + snapped.dy) }
        },
        { coalesceKey: drag.step, gesture: true },
      )
    }

    const finish = () => {
      release.current?.()
      showGuides([])
      if (current.drag) {
        dragged.current = true
        // The click that follows the release is dispatched before this timer runs.
        setTimeout(() => { dragged.current = false }, 0)
      }
    }
    const onUp = (ev: PointerEvent) => { if (ev.pointerId === current.pointerId) finish() }
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape' || !current.drag) return
      // Escape cancels the drag only; it does not also deselect.
      ev.preventDefault()
      ev.stopImmediatePropagation()
      editorStore.getState().revertStep(current.drag.step)
      finish()
    }

    release.current = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      window.removeEventListener('keydown', onKeyDown, true)
      press.current = null
      release.current = null
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
    window.addEventListener('keydown', onKeyDown, true)
  }, [model, showGuides])

  const consumeClick = useCallback(() => {
    const was = dragged.current
    dragged.current = false
    return was
  }, [])

  return { onPointerDown, consumeClick, guides }
}
