'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { isOwnedByControl } from '@/lib/keyboard-shortcuts'

/**
 * Zooming and panning the design canvas.
 *
 * - The scroll wheel (and a trackpad pinch, which arrives as a wheel event)
 *   zooms around the pointer, from "fit" (100 %) up to MAX_ZOOM.
 * - Dragging with Pan active, the middle button, or Space held pans anywhere
 *   (over keys too). Dragging empty canvas with the left button draws a
 *   selection box instead (use-marquee.ts).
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
function wheelPixels(delta: number, mode: number, pageSize: number): number {
  if (mode === 1) return delta * 16
  if (mode === 2) return delta * pageSize
  return delta
}

export interface CanvasZoom {
  view: CanvasView
  /** Zoom around a viewport point, defaulting to the centre for the buttons. */
  zoomBy: (factor: number, point?: { x: number; y: number }) => void
  /** Back to fit. */
  fit: () => void
  mode: 'edit' | 'pan' | 'zoom'
  toggleMode: (mode: 'pan' | 'zoom') => void
  grabbing: boolean
  spaceHeld: boolean
  /** Decide whether a press pans before the canvas handles selection or editing. */
  onPointerDownCapture: (e: React.PointerEvent<HTMLElement>) => void
  /** True for the click that ends a pan, which must not change the selection. Resets itself. */
  consumeClick: () => boolean
}

export function useCanvasZoom(
  viewportRef: React.RefObject<HTMLElement | null>,
  contentRef: React.RefObject<HTMLElement | null>,
): CanvasZoom {
  const [view, setView] = useState<CanvasView>(FIT_VIEW)
  const [mode, setMode] = useState<CanvasZoom['mode']>('edit')
  if (mode === 'pan' && view.scale === MIN_ZOOM) setMode('edit')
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
      // A sideways swipe can include a little vertical movement. Keep its zoom fixed.
      if (!e.ctrlKey && Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        const dx = wheelPixels(e.deltaX, e.deltaMode, s.viewportWidth)
        setView(v => clampView({ ...v, x: v.x - dx }, s))
        return
      }
      const rect = viewport.getBoundingClientRect()
      const factor = Math.exp(-wheelPixels(e.deltaY, e.deltaMode, s.viewportHeight) * 0.002)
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
    if (e.button === 0 && mode === 'zoom' && !spaceRef.current) {
      // Leave the click for zooming, but don't start a layer drag or selection box.
      e.stopPropagation()
      return
    }
    if (e.button !== 1 && !(e.button === 0 && (mode === 'pan' || spaceRef.current))) return
    // The canvas must not also select or drag artwork.
    e.stopPropagation()
    e.preventDefault()
    const startX = e.clientX, startY = e.clientY, pointerId = e.pointerId
    const start = viewRef.current
    setGrabbing(true)

    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return
      const dx = ev.clientX - startX, dy = ev.clientY - startY
      const s = sizes()
      if (s) setView(clampView({ scale: start.scale, x: start.x + dx, y: start.y + dy }, s))
    }
    const finish = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', finish)
      window.removeEventListener('pointercancel', finish)
      setGrabbing(false)
      panned.current = true
      // The click that follows the release is dispatched before this timer runs.
      setTimeout(() => { panned.current = false }, 0)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', finish)
    window.addEventListener('pointercancel', finish)
  }, [mode, sizes])

  const zoomBy = useCallback<CanvasZoom['zoomBy']>((factor, point) => {
    const s = sizes()
    if (!s) return
    setView(v => zoomAt(v, factor, point ?? { x: s.viewportWidth / 2, y: s.viewportHeight / 2 }, s))
  }, [sizes])

  const fit = useCallback(() => {
    setView(FIT_VIEW)
    setMode('edit')
  }, [])

  const consumeClick = useCallback(() => {
    const was = panned.current
    panned.current = false
    return was
  }, [])

  const toggleMode: CanvasZoom['toggleMode'] = next => setMode(active => active === next ? 'edit' : next)
  return { view, zoomBy, fit, mode, toggleMode, grabbing, spaceHeld, onPointerDownCapture, consumeClick }
}
