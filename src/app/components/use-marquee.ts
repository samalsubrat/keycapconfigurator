'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { DesignModel } from '@/lib/svg/design-model'
import { numbers, type Box } from '@/lib/svg/geometry'
import { editorStore } from '@/store/editor-store'
import { unitsPerPixel } from './use-layer-drag'

/**
 * Selecting several keycaps at once by dragging a box across empty canvas.
 * Every key the box touches is selected, live, while the box is drawn; Shift,
 * Ctrl or Cmd adds them to what was selected before. Escape puts the earlier
 * selection back. A press that never moves past MARQUEE_THRESHOLD_PX stays a
 * click (which deselects, as before). Selection is view state: no undo step.
 */

export const MARQUEE_THRESHOLD_PX = 3

/** A screen point as a point of the SVG's viewBox, for an SVG drawn to fit its box (meet, centred). */
export function clientToBoard(viewBox: string, rect: DOMRect | { left: number; top: number; width: number; height: number }, x: number, y: number): { x: number; y: number } {
  const [vx, vy, vw, vh] = numbers(viewBox)
  const scale = unitsPerPixel(viewBox, rect)
  const offsetX = (rect.width - vw / scale) / 2
  const offsetY = (rect.height - vh / scale) / 2
  return { x: vx + (x - rect.left - offsetX) * scale, y: vy + (y - rect.top - offsetY) * scale }
}

/** The keys a box touches (shares some area with), in the design's key order. */
export function keysInBox(design: DesignModel, box: Box): string[] {
  return design.keys
    .filter(k => k.box.x < box.x + box.w && box.x < k.box.x + k.box.w && k.box.y < box.y + box.h && box.y < k.box.y + k.box.h)
    .map(k => k.id)
}

export interface Marquee {
  /** For the canvas viewport: starts a box on a press over empty canvas. */
  onPointerDown: (e: React.PointerEvent<HTMLElement>) => void
  /** True for the click that ends a box, which must not deselect. Resets itself. */
  consumeClick: () => boolean
  /** The box being drawn, in board units, or null. */
  box: Box | null
}

export function useMarquee(model: DesignModel, svgRef: React.RefObject<SVGSVGElement | null>): Marquee {
  const [box, setBox] = useState<Box | null>(null)
  const drew = useRef(false)
  const release = useRef<(() => void) | null>(null)
  useEffect(() => () => release.current?.(), [])

  const onPointerDown = useCallback((e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || release.current || !(e.target instanceof Element)) return
    // Keys are dragged (use-layer-drag.ts); fields and buttons keep their presses.
    if (e.target.closest('[data-key-id],input,button,textarea,select')) return
    const svg = svgRef.current
    if (!svg) return
    const startX = e.clientX, startY = e.clientY, pointerId = e.pointerId
    const adding = e.shiftKey || e.ctrlKey || e.metaKey
    const before = editorStore.getState().selection
    const base = adding ? before : []
    let drawing = false
    let shown = ''

    const toBoard = (x: number, y: number) => clientToBoard(model.viewBox, svg.getBoundingClientRect(), x, y)
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return
      if (!drawing) {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < MARQUEE_THRESHOLD_PX) return
        drawing = true
      }
      const a = toBoard(startX, startY), b = toBoard(ev.clientX, ev.clientY)
      const next = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) }
      setBox(next)
      const hits = keysInBox(model, next)
      const key = hits.join('|')
      if (key === shown) return
      shown = key
      editorStore.getState().select([...base, ...hits.filter(id => !base.includes(id))])
    }
    const finish = () => {
      release.current?.()
      if (drawing) {
        drew.current = true
        // The click that follows the release is dispatched before this timer runs.
        setTimeout(() => { drew.current = false }, 0)
      }
    }
    const up = (ev: PointerEvent) => { if (ev.pointerId === pointerId) finish() }
    const key = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape' || !drawing) return
      ev.preventDefault()
      ev.stopImmediatePropagation()
      editorStore.getState().select(before)
      finish()
    }
    release.current = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      window.removeEventListener('keydown', key, true)
      release.current = null
      setBox(null)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    window.addEventListener('keydown', key, true)
  }, [model, svgRef])

  const consumeClick = useCallback(() => {
    const was = drew.current
    drew.current = false
    return was
  }, [])

  return { onPointerDown, consumeClick, box }
}
