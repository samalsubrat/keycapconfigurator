'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { isOwnedByControl } from '@/lib/keyboard-shortcuts'

/**
 * Zooming and panning the design canvas.
 *
 * - The scroll wheel (and a trackpad pinch, which arrives as a wheel event)
 *   zooms around the pointer, from "fit" (100 %) up to MAX_ZOOM.
 * - When zoomed in, dragging empty canvas pans; so does dragging with the
 *   middle button, or with Space held, anywhere (over keys too).
 * - The view never loses the board: the board always covers the middle of
 *   the view.
 *
 * The canvas content is scaled with a CSS transform, so everything on it
 * (selection outlines, the inline text editor, dragging, which converts
 * pointer movement by the drawn size) follows the zoom with no change.
 * Zoom is view state: not saved, not an undo step.
 */

export const MIN_ZOOM = 1
export const MAX_ZOOM = 8
/** Zoom per button press. */
export const ZOOM_STEP = 1.25
/** Pointer travel, in screen pixels, before a press on empty canvas becomes a pan. */
export const PAN_THRESHOLD_PX = 3

export interface CanvasView {
  scale: number
  /** Offset of the content from where it is laid out, in screen pixels. */
  x: number
  y: number
}

export const FIT_VIEW: CanvasView = { scale: 1, x: 0, y: 0 }

/** Sizes the view math needs: the viewport, and the content as laid out (unscaled, centred in it). */
export interface ViewSizes {
  viewportWidth: number
  viewportHeight: number
  contentWidth: number
  contentHeight: number
}

/**
 * One axis: where the content may sit. It always covers the middle of the
 * viewport, so it can never be panned out of sight, and zooming at any point
 * of the board keeps that point under the pointer (the point is on the board,
 * so the board still covers the middle). At fit it is where it is laid out.
 */
function clampAxis(offset: number, scale: number, viewport: number, content: number): number {
  if (scale <= MIN_ZOOM) return 0
  const layoutOffset = (viewport - content) / 2
  const size = content * scale
  // Its near edge between half the viewport minus its size and half the viewport. `+ 0` turns -0 into 0.
  return Math.min(viewport / 2 - layoutOffset, Math.max(viewport / 2 - size - layoutOffset, offset)) + 0
}

/** A view within the zoom limits, kept on the board. */
export function clampView(view: CanvasView, sizes: ViewSizes): CanvasView {
  const scale = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, view.scale))
  return {
    scale,
    x: clampAxis(view.x, scale, sizes.viewportWidth, sizes.contentWidth),
    y: clampAxis(view.y, scale, sizes.viewportHeight, sizes.contentHeight),
  }
}

/**
 * Zoom by `factor` around a point of the viewport (pixels from its top-left):
 * the board point under it stays under it, as far as the limits allow.
 */
export function zoomAt(view: CanvasView, factor: number, point: { x: number; y: number }, sizes: ViewSizes): CanvasView {
  const scale = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, view.scale * factor))
  const ox = (sizes.viewportWidth - sizes.contentWidth) / 2
  const oy = (sizes.viewportHeight - sizes.contentHeight) / 2
  // The content point under `point`, in unscaled content pixels.
  const lx = (point.x - ox - view.x) / view.scale
  const ly = (point.y - oy - view.y) / view.scale
  return clampView({ scale, x: point.x - ox - lx * scale, y: point.y - oy - ly * scale }, sizes)
}

/** Wheel movement in pixels, whatever unit the device reports it in. */
function wheelPixels(e: WheelEvent, pageHeight: number): number {
  if (e.deltaMode === 1) return e.deltaY * 16
  if (e.deltaMode === 2) return e.deltaY * pageHeight
  return e.deltaY
}

export interface CanvasZoom {
  view: CanvasView
  /** Zoom by a factor around the viewport's centre (the zoom buttons). */
  zoomBy: (factor: number) => void
  /** Back to fit. */
  fit: () => void
  /** True while panning, or while Space is held for it (for the cursor). */
  grabbing: boolean
  spaceHeld: boolean
  /** For the viewport: decides, before the canvas sees it, whether a press pans. */
  onPointerDownCapture: (e: React.PointerEvent<HTMLElement>) => void
  /** True for the click that ends a pan, which must not change the selection. Resets itself. */
  consumeClick: () => boolean
}

export function useCanvasZoom(
  viewportRef: React.RefObject<HTMLElement | null>,
  contentRef: React.RefObject<HTMLElement | null>,
): CanvasZoom {
  const [view, setView] = useState<CanvasView>(FIT_VIEW)
  const [grabbing, setGrabbing] = useState(false)
  const [spaceHeld, setSpaceHeld] = useState(false)
  // The view a pan starts from (read in event handlers, which outlive a render).
  const viewRef = useRef(view)
  useEffect(() => { viewRef.current = view }, [view])
  const panned = useRef(false)
  const spaceRef = useRef(false)

  const sizes = useCallback((): ViewSizes | null => {
    const viewport = viewportRef.current, content = contentRef.current
    if (!viewport || !content) return null
    return {
      viewportWidth: viewport.clientWidth,
      viewportHeight: viewport.clientHeight,
      contentWidth: content.offsetWidth,
      contentHeight: content.offsetHeight,
    }
  }, [viewportRef, contentRef])

  // The wheel: a native listener, because React's is passive and cannot stop the page from scrolling.
  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport) return
    const onWheel = (e: WheelEvent) => {
      const s = sizes()
      if (!s) return
      e.preventDefault()
      const rect = viewport.getBoundingClientRect()
      const factor = Math.exp(-wheelPixels(e, s.viewportHeight) * 0.002)
      setView(v => zoomAt(v, factor, { x: e.clientX - rect.left, y: e.clientY - rect.top }, s))
    }
    viewport.addEventListener('wheel', onWheel, { passive: false })
    return () => viewport.removeEventListener('wheel', onWheel)
  }, [viewportRef, sizes])

  // Keep the view on the board when the window (and so the viewport) changes size.
  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      const s = sizes()
      if (s) setView(v => clampView(v, s))
    })
    observer.observe(viewport)
    return () => observer.disconnect()
  }, [viewportRef, sizes])

  // Space held: the next drag pans, wherever it starts.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat || isOwnedByControl(e.target)) return
      e.preventDefault()
      spaceRef.current = true
      setSpaceHeld(true)
    }
    const up = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return
      spaceRef.current = false
      setSpaceHeld(false)
    }
    const blur = () => { spaceRef.current = false; setSpaceHeld(false) }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', blur)
    }
  }, [])

  const onPointerDownCapture = useCallback((e: React.PointerEvent<HTMLElement>) => {
    if (!(e.target instanceof Element) || e.target.closest('input')) return
    const onKey = e.target.closest('[data-key-id]') !== null
    // The middle button and Space pan from anywhere; the left button pans from empty canvas only.
    const forced = e.button === 1 || (e.button === 0 && spaceRef.current)
    if (!forced && !(e.button === 0 && !onKey)) return
    if (forced) {
      // The canvas must not also select or drag artwork.
      e.stopPropagation()
      e.preventDefault()
    }
    const startX = e.clientX, startY = e.clientY, pointerId = e.pointerId
    const start = viewRef.current
    let moving = forced
    if (forced) setGrabbing(true)

    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return
      const dx = ev.clientX - startX, dy = ev.clientY - startY
      if (!moving) {
        if (Math.hypot(dx, dy) < PAN_THRESHOLD_PX) return
        moving = true
        setGrabbing(true)
      }
      const s = sizes()
      if (s) setView(clampView({ scale: start.scale, x: start.x + dx, y: start.y + dy }, s))
    }
    const finish = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      setGrabbing(false)
      if (moving) {
        panned.current = true
        // The click that follows the release is dispatched before this timer runs.
        setTimeout(() => { panned.current = false }, 0)
      }
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
  }, [sizes])

  const zoomBy = useCallback((factor: number) => {
    const s = sizes()
    if (!s) return
    setView(v => zoomAt(v, factor, { x: s.viewportWidth / 2, y: s.viewportHeight / 2 }, s))
  }, [sizes])

  const fit = useCallback(() => setView(FIT_VIEW), [])

  const consumeClick = useCallback(() => {
    const was = panned.current
    panned.current = false
    return was
  }, [])

  return { view, zoomBy, fit, grabbing, spaceHeld, onPointerDownCapture, consumeClick }
}
